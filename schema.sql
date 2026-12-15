-- BFG CMMS/EAM - PostgreSQL schema
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  pass_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  unit TEXT,
  phone TEXT,
  active BOOLEAN DEFAULT TRUE,
  hr JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS assets(
  id TEXT PRIMARY KEY,
  parent TEXT,
  code TEXT UNIQUE,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  cls TEXT,
  status TEXT,
  crit TEXT,
  maker TEXT,
  model TEXT,
  serial TEXT,
  year TEXT,
  install TEXT,
  power TEXT,
  hours NUMERIC DEFAULT 0,
  history JSONB DEFAULT '[]'::jsonb,
  ext JSONB DEFAULT '{}'::jsonb,
  propCode TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS requests(
  id TEXT PRIMARY KEY,
  no TEXT UNIQUE,
  type TEXT,
  unit TEXT,
  requester TEXT,
  asset_id TEXT REFERENCES assets(id),
  descr TEXT,
  urgency TEXT,
  impact BOOLEAN DEFAULT FALSE,
  status TEXT,
  form JSONB DEFAULT '{}'::jsonb,
  history JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS work_orders(
  id TEXT PRIMARY KEY,
  no TEXT UNIQUE,
  type TEXT,
  asset_id TEXT REFERENCES assets(id),
  descr TEXT,
  priority TEXT,
  assignee TEXT REFERENCES users(id),
  status TEXT,
  req_id TEXT REFERENCES requests(id),
  ptw BOOLEAN DEFAULT FALSE,
  ptw_id TEXT,
  times JSONB DEFAULT '{}'::jsonb,
  parts JSONB DEFAULT '[]'::jsonb,
  media JSONB DEFAULT '{}'::jsonb,
  report JSONB DEFAULT '{}'::jsonb,
  est NUMERIC,
  costs JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS pm_plans(
  id TEXT PRIMARY KEY,
  asset_id TEXT REFERENCES assets(id),
  title TEXT,
  interval_days INT,
  last_run TIMESTAMPTZ,
  spec TEXT,
  owner TEXT REFERENCES users(id),
  sup TEXT REFERENCES users(id),
  kind TEXT,
  checklist JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS items(
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE,
  name TEXT,
  unit TEXT,
  stock NUMERIC,
  min_stock NUMERIC,
  price NUMERIC,
  loc TEXT,
  cat TEXT,
  max_stock NUMERIC,
  part_type TEXT,
  key_for JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS stock_docs(
  id TEXT PRIMARY KEY,
  no TEXT UNIQUE,
  kind TEXT,
  item_id TEXT REFERENCES items(id),
  qty NUMERIC,
  at TIMESTAMPTZ,
  by_name TEXT,
  wo TEXT
);
CREATE TABLE IF NOT EXISTS permits(
  id TEXT PRIMARY KEY,
  no TEXT UNIQUE,
  type TEXT,
  wo_id TEXT,
  from_at TIMESTAMPTZ,
  to_at TIMESTAMPTZ,
  status TEXT,
  issuer TEXT,
  holder TEXT,
  conditions TEXT,
  checks JSONB,
  approved_at TIMESTAMPTZ,
  signature TEXT
);
CREATE TABLE IF NOT EXISTS instruments(
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE,
  name TEXT,
  asset_id TEXT,
  period_days INT,
  last_cal TIMESTAMPTZ,
  type TEXT,
  cls TEXT
);
CREATE TABLE IF NOT EXISTS contractors(
  id TEXT PRIMARY KEY,
  name TEXT,
  field TEXT,
  reg TEXT,
  score NUMERIC,
  docs_exp TIMESTAMPTZ,
  people INT
);
CREATE TABLE IF NOT EXISTS contracts(
  id TEXT PRIMARY KEY,
  no TEXT UNIQUE,
  title TEXT,
  party TEXT,
  type TEXT,
  amount NUMERIC,
  used NUMERIC,
  from_at TIMESTAMPTZ,
  to_at TIMESTAMPTZ,
  status TEXT
);
CREATE TABLE IF NOT EXISTS projects(
  id TEXT PRIMARY KEY,
  code TEXT,
  title TEXT,
  mgr TEXT,
  budget NUMERIC,
  spent NUMERIC,
  from_at TIMESTAMPTZ,
  to_at TIMESTAMPTZ,
  status TEXT,
  wbs JSONB,
  assets JSONB,
  contractor TEXT,
  team JSONB,
  descr TEXT
);
CREATE TABLE IF NOT EXISTS tools(
  id TEXT PRIMARY KEY,
  code TEXT,
  name TEXT,
  health TEXT,
  holder TEXT,
  due TIMESTAMPTZ,
  loan_at TIMESTAMPTZ,
  grp TEXT,
  brand TEXT,
  model TEXT,
  serial TEXT,
  status TEXT,
  price NUMERIC,
  prop TEXT,
  loc TEXT,
  store TEXT,
  factory TEXT,
  unit TEXT,
  buy_date TEXT,
  life TEXT,
  last_srv TEXT,
  next_srv TEXT,
  img TEXT,
  files JSONB,
  note TEXT
);
CREATE TABLE IF NOT EXISTS tool_loans(
  id TEXT PRIMARY KEY,
  no TEXT,
  tool_id TEXT REFERENCES tools(id),
  giver TEXT,
  giver_id TEXT,
  holder TEXT,
  holder_name TEXT,
  post TEXT,
  unit TEXT,
  factory TEXT,
  project_id TEXT,
  wo_id TEXT,
  asset_id TEXT,
  place TEXT,
  purpose TEXT,
  days NUMERIC,
  out TIMESTAMPTZ,
  due TIMESTAMPTZ,
  cond_out TEXT,
  img_out TEXT,
  sig_giver TEXT,
  sig_holder TEXT,
  note TEXT,
  returned_at TIMESTAMPTZ,
  cond_in TEXT,
  health TEXT,
  damage TEXT,
  missing TEXT,
  img_in TEXT,
  sig_in TEXT,
  approved_by TEXT,
  return_note TEXT,
  was_late BOOLEAN
);
CREATE TABLE IF NOT EXISTS docs(
  id TEXT PRIMARY KEY,
  code TEXT,
  title TEXT,
  cat TEXT,
  ver INT,
  status TEXT,
  size TEXT,
  fmt TEXT,
  at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS leaves(
  id TEXT PRIMARY KEY,
  no TEXT,
  kind TEXT,
  type TEXT,
  -- "user" is a reserved keyword in PostgreSQL and must stay quoted.
  "user" TEXT REFERENCES users(id),
  from_at TIMESTAMPTZ,
  to_at TIMESTAMPTZ,
  date TIMESTAMPTZ,
  h1 TEXT,
  h2 TEXT,
  days NUMERIC,
  hours NUMERIC,
  reason TEXT,
  note TEXT,
  status TEXT,
  reject_reason TEXT,
  files JSONB,
  trail JSONB
);
CREATE TABLE IF NOT EXISTS plan_events(
  id TEXT PRIMARY KEY,
  title TEXT,
  type TEXT,
  prio TEXT,
  status TEXT,
  date TIMESTAMPTZ,
  h1 TEXT,
  h2 TEXT,
  dur NUMERIC,
  descr TEXT,
  goals TEXT,
  note TEXT,
  files JSONB,
  imgs JSONB,
  links JSONB,
  who TEXT REFERENCES users(id),
  team JSONB,
  unit TEXT,
  factory TEXT,
  project_id TEXT,
  wo_id TEXT,
  asset_id TEXT,
  sub_asset_id TEXT,
  req_id TEXT,
  pm_id TEXT,
  hse_id TEXT,
  progress NUMERIC,
  tasks JSONB,
  reports JSONB,
  trail JSONB
);
CREATE TABLE IF NOT EXISTS comments(
  id TEXT PRIMARY KEY,
  ent TEXT,
  rec_id TEXT,
  parent TEXT,
  t TIMESTAMPTZ,
  by_user TEXT,
  by_id TEXT,
  text TEXT,
  atts JSONB,
  mentions JSONB
);
CREATE TABLE IF NOT EXISTS audit_x(
  id TEXT PRIMARY KEY,
  t TIMESTAMPTZ,
  u TEXT,
  uid TEXT,
  role TEXT,
  action TEXT,
  mod TEXT,
  entity TEXT,
  note TEXT,
  before JSONB,
  after JSONB
);
CREATE TABLE IF NOT EXISTS msg_groups(
  id TEXT PRIMARY KEY,
  name TEXT,
  owner TEXT,
  members JSONB,
  access TEXT
);
CREATE TABLE IF NOT EXISTS messages(
  id BIGSERIAL PRIMARY KEY,
  chat_key TEXT NOT NULL,
  by_user TEXT REFERENCES users(id),
  at TIMESTAMPTZ DEFAULT now(),
  body TEXT,
  img TEXT,
  file JSONB,
  voice TEXT,
  reply_to BIGINT,
  seen_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_wo_asset ON work_orders(asset_id);
CREATE INDEX IF NOT EXISTS idx_wo_status ON work_orders(status);
CREATE INDEX IF NOT EXISTS idx_msg_chat ON messages(chat_key);
CREATE INDEX IF NOT EXISTS idx_audit_t ON audit_x(t DESC);


-- Bespar 1 organizational categories and data-quality extensions

-- Organizational category is intentionally separate from functional location.
-- A factory has many categories; each asset belongs to one category.
CREATE TABLE IF NOT EXISTS asset_categories (
  id TEXT PRIMARY KEY,
  factory_asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(factory_asset_id, code),
  UNIQUE(factory_asset_id, name)
);

ALTER TABLE assets ADD COLUMN IF NOT EXISTS category_id TEXT REFERENCES asset_categories(id) ON DELETE SET NULL;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS requires_coding BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE items ADD COLUMN IF NOT EXISTS ext JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS recurring BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS source_ref TEXT;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS ext JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Data-quality fields make provisional 1405 values explicit and queryable.
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS confirmation_status TEXT NOT NULL DEFAULT 'confirmed';
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS provisional_fields JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS period_label TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS asset_spare_parts (
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL DEFAULT 'key-spare',
  quantity_required NUMERIC,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  row_version BIGINT NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id),
  updated_at TIMESTAMPTZ,
  updated_by TEXT REFERENCES users(id),
  deleted_at TIMESTAMPTZ,
  deleted_by TEXT REFERENCES users(id),
  delete_reason TEXT,
  PRIMARY KEY(asset_id, item_id)
);

-- A WO can have one primary asset and additional related/candidate assets.
CREATE TABLE IF NOT EXISTS work_order_assets (
  work_order_id TEXT NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('primary','related','candidate')),
  is_confirmed BOOLEAN NOT NULL DEFAULT TRUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY(work_order_id, asset_id, relation_type)
);

CREATE INDEX IF NOT EXISTS idx_asset_categories_factory ON asset_categories(factory_asset_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_assets_category ON assets(category_id);
CREATE INDEX IF NOT EXISTS idx_wo_confirmation ON work_orders(confirmation_status) WHERE confirmation_status <> 'confirmed';
CREATE INDEX IF NOT EXISTS idx_wo_period_label ON work_orders(period_label);
CREATE INDEX IF NOT EXISTS idx_wo_assets_asset ON work_order_assets(asset_id);


-- Equipment V2 Phase 1 foundation

-- Phase 1 is additive. Existing columns and records remain untouched.
ALTER TABLE assets ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS deleted_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS delete_reason TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS row_version BIGINT NOT NULL DEFAULT 1;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS health_score NUMERIC(5,2) CHECK (health_score IS NULL OR (health_score >= 0 AND health_score <= 100));
ALTER TABLE assets ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE assets ADD COLUMN IF NOT EXISTS activity_type TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS manufacturer_country TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS install_date DATE;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS operational_status TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS responsible_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS general_notes TEXT;
ALTER TABLE assets ADD COLUMN IF NOT EXISTS record_status TEXT NOT NULL DEFAULT 'complete';
ALTER TABLE assets ADD COLUMN IF NOT EXISTS updated_by TEXT REFERENCES users(id) ON DELETE SET NULL;
DO $$ BEGIN
  ALTER TABLE assets ADD CONSTRAINT assets_record_status_check
    CHECK (record_status IN ('draft','complete'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE INDEX IF NOT EXISTS idx_assets_record_status_active
  ON assets(record_status, updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS feature_flags (
  key TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  rollout_percent SMALLINT NOT NULL DEFAULT 0 CHECK (rollout_percent BETWEEN 0 AND 100),
  allowed_roles JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO feature_flags(key,enabled,rollout_percent,allowed_roles,metadata)
VALUES('equipment_v2',TRUE,100,'["admin","mgr","planner","tech","op","store","hse","cal"]'::jsonb,
       '{"phase":1,"fallback":"classic-equipment"}'::jsonb)
ON CONFLICT(key) DO NOTHING;

CREATE TABLE IF NOT EXISTS system_restore_points (
  id UUID PRIMARY KEY,
  scope TEXT NOT NULL,
  label TEXT NOT NULL,
  storage_path TEXT,
  checksum TEXT,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('creating','created','verified','failed','restored')),
  table_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_assets_parent_active_order ON assets(parent, is_active, sort_order) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_assets_equipment_list ON assets(type, category_id, status, crit) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_assets_search_lower_name ON assets(lower(name)) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_assets_updated_at ON assets(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_pm_asset_last ON pm_plans(asset_id,last_run DESC);
CREATE INDEX IF NOT EXISTS idx_restore_points_scope_time ON system_restore_points(scope,created_at DESC);


-- Second Correction foundation
BEGIN;

-- Second Correction: shared-data, authorization, concurrency, notification,
-- failure/RCA, AI provenance and offline synchronization foundation.
-- Additive only: no historical record is deleted or rewritten.

UPDATE users SET name='حافظ بایرامیان',unit='مدیریت سیستم'
WHERE username='admin' AND (name IS DISTINCT FROM 'حافظ بایرامیان' OR unit IS DISTINCT FROM 'مدیریت سیستم');

CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT NOT NULL,
  permission TEXT NOT NULL,
  granted BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(role,permission)
);
INSERT INTO role_permissions(role,permission) VALUES
 ('admin','*'),('mgr','equipment.view'),('mgr','request.view'),('mgr','request.create'),('mgr','request.triage'),
 ('mgr','work_order.view'),('mgr','work_order.create'),('mgr','work_order.edit'),('mgr','failure.view'),('mgr','failure.create'),('mgr','failure.review'),
 ('planner','equipment.view'),('planner','request.view'),('planner','request.create'),('planner','request.triage'),('planner','work_order.view'),('planner','work_order.create'),('planner','work_order.edit'),('planner','failure.view'),('planner','failure.create'),
 ('tech','equipment.view'),('tech','request.view'),('tech','request.create'),('tech','work_order.view'),('tech','work_order.execute'),('tech','failure.view'),('tech','failure.create'),
 ('op','equipment.view'),('op','request.view'),('op','request.create'),('op','failure.view'),('op','failure.create'),
 ('store','equipment.view'),('store','inventory.view'),('store','inventory.edit'),('store','work_order.view'),
 ('hse','equipment.view'),('hse','request.view'),('hse','work_order.view'),('hse','failure.view'),
 ('cal','equipment.view'),('cal','work_order.view'),
 ('mgr','notification.view'),('mgr','notification.create'),('planner','notification.view'),('planner','notification.create'),
 ('tech','notification.view'),('op','notification.view'),('store','notification.view'),('hse','notification.view'),('cal','notification.view')
ON CONFLICT(role,permission) DO NOTHING;

CREATE TABLE IF NOT EXISTS user_scopes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope_type TEXT NOT NULL CHECK(scope_type IN ('company','factory','equipment')),
  scope_id TEXT NOT NULL,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,scope_type,scope_id)
);

ALTER TABLE requests ADD COLUMN IF NOT EXISTS row_version BIGINT NOT NULL DEFAULT 1;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE requests ADD COLUMN IF NOT EXISTS updated_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS provenance_status TEXT NOT NULL DEFAULT 'verified';

ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS row_version BIGINT NOT NULL DEFAULT 1;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS updated_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS provenance_status TEXT NOT NULL DEFAULT 'verified';

ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS row_version BIGINT NOT NULL DEFAULT 1;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS updated_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS provenance_status TEXT NOT NULL DEFAULT 'verified';

ALTER TABLE items ADD COLUMN IF NOT EXISTS row_version BIGINT NOT NULL DEFAULT 1;
ALTER TABLE items ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE items ADD COLUMN IF NOT EXISTS updated_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE items ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','critical')),
  entity_type TEXT,
  entity_id TEXT,
  factory_id TEXT,
  equipment_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS notification_recipients (
  notification_id UUID NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delivered_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  delivery_channels JSONB NOT NULL DEFAULT '["in_app"]'::jsonb,
  delivery_status JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY(notification_id,user_id)
);

CREATE TABLE IF NOT EXISTS event_outbox (
  id UUID PRIMARY KEY,
  event_type TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  payload JSONB NOT NULL,
  recipient_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS failures (
  id UUID PRIMARY KEY,
  failure_no TEXT UNIQUE NOT NULL,
  equipment_id TEXT NOT NULL REFERENCES assets(id),
  sub_equipment_id TEXT REFERENCES assets(id),
  component_id TEXT REFERENCES assets(id),
  occurred_at TIMESTAMPTZ NOT NULL,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  condition TEXT,
  symptoms JSONB NOT NULL DEFAULT '[]'::jsonb,
  description TEXT,
  failure_type TEXT,
  failure_mode TEXT,
  failure_code TEXT,
  cause TEXT,
  effect TEXT,
  severity SMALLINT CHECK(severity BETWEEN 1 AND 10),
  frequency SMALLINT CHECK(frequency BETWEEN 1 AND 10),
  detectability SMALLINT CHECK(detectability BETWEEN 1 AND 10),
  risk_score INTEGER GENERATED ALWAYS AS (COALESCE(severity,0)*COALESCE(frequency,0)*COALESCE(detectability,0)) STORED,
  downtime_minutes INTEGER CHECK(downtime_minutes IS NULL OR downtime_minutes >= 0),
  technician_report TEXT,
  status TEXT NOT NULL DEFAULT 'reported' CHECK(status IN ('reported','under_review','diagnosed','action_planned','resolved','verified','cancelled')),
  provenance_status TEXT NOT NULL DEFAULT 'verified' CHECK(provenance_status IN ('verified','ai_detected','ai_predicted','ai_suggested','inferred','pending_verification')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  row_version BIGINT NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS failure_measurements (
  id UUID PRIMARY KEY,
  failure_id UUID NOT NULL REFERENCES failures(id) ON DELETE CASCADE,
  measurement_type TEXT NOT NULL,
  value NUMERIC,
  unit TEXT,
  measured_at TIMESTAMPTZ NOT NULL,
  source TEXT NOT NULL,
  provenance_status TEXT NOT NULL DEFAULT 'verified',
  created_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS failure_attachments (
  id UUID PRIMARY KEY,
  failure_id UUID NOT NULL REFERENCES failures(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  checksum TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rca_cases (
  id UUID PRIMARY KEY,
  failure_id UUID NOT NULL REFERENCES failures(id),
  method TEXT NOT NULL CHECK(method IN ('5_why','fishbone','fault_tree','pareto','trend','repeated_failure','fmea','other')),
  title TEXT NOT NULL,
  analysis JSONB NOT NULL DEFAULT '{}'::jsonb,
  root_cause TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','under_review','approved','rejected','verified')),
  approved_by TEXT REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  row_version BIGINT NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS ai_runs (
  id UUID PRIMARY KEY,
  purpose TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  factory_id TEXT,
  equipment_id TEXT REFERENCES assets(id),
  failure_id UUID REFERENCES failures(id),
  context_manifest JSONB NOT NULL,
  prompt_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('queued','running','succeeded','failed','timed_out')),
  response_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_code TEXT,
  duration_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS ai_recommendations (
  id UUID PRIMARY KEY,
  ai_run_id UUID NOT NULL REFERENCES ai_runs(id),
  recommendation_type TEXT NOT NULL,
  recommendation TEXT NOT NULL,
  reason TEXT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  confidence NUMERIC(5,4) CHECK(confidence BETWEEN 0 AND 1),
  source_context JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending_approval' CHECK(status IN ('ai_suggested','pending_approval','approved','rejected','applied','verified')),
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  row_version BIGINT NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  user_id TEXT NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY(user_id,idempotency_key)
);
CREATE TABLE IF NOT EXISTS sync_commands (
  id UUID PRIMARY KEY,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  command_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  base_version BIGINT,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','applied','conflict','rejected')),
  conflict JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  applied_at TIMESTAMPTZ,
  UNIQUE(client_id,id)
);

CREATE INDEX IF NOT EXISTS idx_user_scopes_lookup ON user_scopes(user_id,scope_type,scope_id);
CREATE INDEX IF NOT EXISTS idx_notification_recipient_unread ON notification_recipients(user_id,read_at) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outbox_pending ON event_outbox(occurred_at) WHERE published_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_failures_equipment_time ON failures(equipment_id,occurred_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_failures_critical ON failures(risk_score DESC) WHERE deleted_at IS NULL AND status NOT IN ('verified','cancelled');
CREATE INDEX IF NOT EXISTS idx_ai_recommendation_status ON ai_recommendations(status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_user_status ON sync_commands(user_id,status,created_at);

COMMIT;


-- AI orchestration foundation
BEGIN;

-- Provider-neutral backend AI orchestration and deterministic health foundations.
INSERT INTO role_permissions(role,permission) VALUES
 ('admin','ai.use'),('admin','ai.review'),('admin','ai.configure'),('mgr','ai.use'),('mgr','ai.review'),
 ('planner','ai.use'),('planner','ai.review'),('tech','ai.use'),('hse','ai.use')
ON CONFLICT(role,permission) DO NOTHING;

CREATE TABLE IF NOT EXISTS ai_provider_policies (
  provider TEXT PRIMARY KEY CHECK(provider IN ('local','deepseek','gemini')),
  enabled BOOLEAN NOT NULL DEFAULT false,
  allowed_purposes JSONB NOT NULL DEFAULT '[]'::jsonb,
  allow_sensitive_context BOOLEAN NOT NULL DEFAULT false,
  allow_search BOOLEAN NOT NULL DEFAULT false,
  data_region_note TEXT,
  updated_by TEXT REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  row_version BIGINT NOT NULL DEFAULT 1
);
INSERT INTO ai_provider_policies(provider,enabled,allowed_purposes,allow_sensitive_context,allow_search,data_region_note) VALUES
 ('local',true,'["failure_diagnosis","rca","repair_recommendation","wizard_suggestion","pm_review","checklist_review","trend_analysis"]',true,false,'On-premise preferred'),
 ('deepseek',false,'["failure_diagnosis","rca","repair_recommendation","trend_analysis"]',false,false,'Enable only after data-processing approval'),
 ('gemini',false,'["failure_diagnosis","repair_recommendation","wizard_suggestion","pm_review","checklist_review"]',false,false,'Enable only in an officially supported deployment region')
ON CONFLICT(provider) DO NOTHING;

CREATE TABLE IF NOT EXISTS checklist_templates (
  id UUID PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  equipment_class TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  items JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','inactive')),
  created_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  row_version BIGINT NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS checklist_executions (
  id UUID PRIMARY KEY,
  template_id UUID NOT NULL REFERENCES checklist_templates(id),
  equipment_id TEXT NOT NULL REFERENCES assets(id),
  work_order_id TEXT REFERENCES work_orders(id),
  started_by TEXT NOT NULL REFERENCES users(id),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK(status IN ('in_progress','completed','cancelled','pending_sync')),
  overall_status TEXT CHECK(overall_status IN ('passed','acceptable','failed','incomplete')),
  provenance_status TEXT NOT NULL DEFAULT 'verified',
  row_version BIGINT NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS checklist_results (
  execution_id UUID NOT NULL REFERENCES checklist_executions(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  result TEXT NOT NULL CHECK(result IN ('ok','nok','na')),
  value_numeric NUMERIC,
  value_text TEXT,
  unit TEXT,
  note TEXT,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  recorded_by TEXT NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(execution_id,item_key)
);

CREATE TABLE IF NOT EXISTS equipment_health_snapshots (
  id UUID PRIMARY KEY,
  equipment_id TEXT NOT NULL REFERENCES assets(id),
  score NUMERIC(5,2) CHECK(score BETWEEN 0 AND 100),
  status TEXT NOT NULL CHECK(status IN ('calculated','insufficient_data')),
  factors JSONB NOT NULL,
  model_version TEXT NOT NULL,
  evidence_cutoff TIMESTAMPTZ NOT NULL,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(equipment_id,evidence_cutoff,model_version)
);
CREATE TABLE IF NOT EXISTS ai_feedback (
  id UUID PRIMARY KEY,
  recommendation_id UUID NOT NULL REFERENCES ai_recommendations(id),
  outcome TEXT NOT NULL CHECK(outcome IN ('helpful','not_helpful','partially_helpful','incorrect','unsafe')),
  note TEXT,
  verified_result JSONB,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_checklist_execution_equipment ON checklist_executions(equipment_id,started_at DESC);
CREATE INDEX IF NOT EXISTS idx_health_equipment_time ON equipment_health_snapshots(equipment_id,calculated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_run_equipment_time ON ai_runs(equipment_id,created_at DESC);

COMMIT;

BEGIN;

CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL,
  previous_refresh_token_hash TEXT,
  csrf_token_hash TEXT NOT NULL,
  absolute_expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_reason TEXT,
  rotated_at TIMESTAMPTZ,
  user_agent TEXT,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_sessions_refresh_hash
  ON auth_sessions(refresh_token_hash);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_previous_refresh
  ON auth_sessions(previous_refresh_token_hash)
  WHERE previous_refresh_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user_active
  ON auth_sessions(user_id)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS login_attempts (
  id UUID PRIMARY KEY,
  subject_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  succeeded BOOLEAN NOT NULL,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_window
  ON login_attempts(subject_hash, ip_hash, attempted_at DESC);

COMMIT;

BEGIN;

CREATE TABLE IF NOT EXISTS maintenance_counters (
  name TEXT PRIMARY KEY,
  value BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS maintenance_corrections (
  id UUID PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('request','work_order','pm_plan')),
  entity_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  patch JSONB NOT NULL,
  previous_row_version BIGINT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE requests ADD COLUMN IF NOT EXISTS requester_id TEXT REFERENCES users(id);
ALTER TABLE requests ADD COLUMN IF NOT EXISTS work_order_id TEXT;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS cancel_reason TEXT;

ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS pm_id TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS hold_reason TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS cancelled_by TEXT REFERENCES users(id);

ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS cancel_reason TEXT;

DO $$ BEGIN
  ALTER TABLE requests
    ADD CONSTRAINT requests_work_order_fk FOREIGN KEY (work_order_id) REFERENCES work_orders(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE work_orders
    ADD CONSTRAINT work_orders_pm_fk FOREIGN KEY (pm_id) REFERENCES pm_plans(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_requests_asset_active ON requests(asset_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_requests_work_order ON requests(work_order_id);
CREATE INDEX IF NOT EXISTS idx_pm_asset_active ON pm_plans(asset_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_wo_pm ON work_orders(pm_id);
CREATE INDEX IF NOT EXISTS idx_maintenance_corrections_entity
  ON maintenance_corrections(entity_type, entity_id, created_at DESC);

INSERT INTO role_permissions(role, permission) VALUES
  ('mgr','pm.view'),('mgr','pm.create'),('mgr','pm.edit'),('mgr','pm.generate'),('mgr','pm.archive'),('mgr','pm.cancel'),('mgr','pm.correct'),
  ('mgr','request.edit'),('mgr','request.archive'),('mgr','request.cancel'),('mgr','request.correct'),
  ('mgr','work_order.close'),('mgr','work_order.archive'),('mgr','work_order.cancel'),('mgr','work_order.correct'),
  ('planner','pm.view'),('planner','pm.create'),('planner','pm.edit'),('planner','pm.generate'),('planner','pm.archive'),('planner','pm.cancel'),
  ('planner','request.edit'),('planner','request.archive'),('planner','request.cancel'),
  ('planner','work_order.close'),('planner','work_order.archive'),('planner','work_order.cancel'),
  ('tech','pm.view'),('tech','work_order.cancel'),
  ('op','pm.view'),('hse','pm.view'),('cal','pm.view'),('store','pm.view')
ON CONFLICT(role, permission) DO NOTHING;

COMMIT;

-- Immutable inventory ledger, warehouses, work-order costs and file metadata.
-- File bytes are not stored in PostgreSQL or the browser. No historical row is deleted.

BEGIN;

CREATE TABLE IF NOT EXISTS warehouses (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  factory_asset_id TEXT REFERENCES assets(id),
  active BOOLEAN NOT NULL DEFAULT true,
  row_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT REFERENCES users(id),
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS storage_locations (
  id TEXT PRIMARY KEY,
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  row_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT REFERENCES users(id),
  deleted_at TIMESTAMPTZ,
  UNIQUE(warehouse_id, code)
);

CREATE TABLE IF NOT EXISTS item_balances (
  item_id TEXT NOT NULL REFERENCES items(id),
  location_id TEXT NOT NULL REFERENCES storage_locations(id),
  on_hand NUMERIC NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved NUMERIC NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  row_version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(item_id, location_id),
  CHECK (reserved <= on_hand)
);

CREATE TABLE IF NOT EXISTS inventory_ledger (
  id UUID PRIMARY KEY,
  entry_no TEXT NOT NULL UNIQUE,
  movement TEXT NOT NULL CHECK (movement IN ('receipt','issue','reserve','release','consume','return')),
  item_id TEXT NOT NULL REFERENCES items(id),
  location_id TEXT NOT NULL REFERENCES storage_locations(id),
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  qty NUMERIC NOT NULL CHECK (qty > 0),
  unit_cost NUMERIC NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  work_order_id TEXT REFERENCES work_orders(id),
  equipment_id TEXT REFERENCES assets(id),
  reservation_id UUID,
  reverses_entry_id UUID REFERENCES inventory_ledger(id),
  note TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS inventory_reservations (
  id UUID PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id),
  location_id TEXT NOT NULL REFERENCES storage_locations(id),
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  work_order_id TEXT NOT NULL REFERENCES work_orders(id),
  equipment_id TEXT REFERENCES assets(id),
  qty NUMERIC NOT NULL CHECK (qty > 0),
  remaining NUMERIC NOT NULL CHECK (remaining >= 0),
  status TEXT NOT NULL CHECK (status IN ('open','consumed','released')),
  row_version BIGINT NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS work_order_parts (
  id UUID PRIMARY KEY,
  work_order_id TEXT NOT NULL REFERENCES work_orders(id),
  item_id TEXT NOT NULL REFERENCES items(id),
  equipment_id TEXT NOT NULL REFERENCES assets(id),
  location_id TEXT NOT NULL REFERENCES storage_locations(id),
  ledger_entry_id UUID NOT NULL REFERENCES inventory_ledger(id),
  qty NUMERIC NOT NULL CHECK (qty > 0),
  unit_cost NUMERIC NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS work_order_costs (
  id UUID PRIMARY KEY,
  work_order_id TEXT NOT NULL REFERENCES work_orders(id),
  equipment_id TEXT REFERENCES assets(id),
  kind TEXT NOT NULL CHECK (kind IN ('labor','part','external_service')),
  direction TEXT NOT NULL DEFAULT 'debit' CHECK (direction IN ('debit','credit')),
  description TEXT,
  hours NUMERIC,
  rate NUMERIC,
  amount NUMERIC NOT NULL CHECK (amount >= 0),
  ledger_entry_id UUID REFERENCES inventory_ledger(id),
  source TEXT NOT NULL CHECK (source IN ('server','labor','external_service','return')),
  voided_at TIMESTAMPTZ,
  row_version BIGINT NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS work_order_files (
  id UUID PRIMARY KEY,
  work_order_id TEXT NOT NULL REFERENCES work_orders(id),
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  media_type TEXT NOT NULL,
  byte_size BIGINT NOT NULL CHECK (byte_size > 0),
  sha256 TEXT NOT NULL,
  phase TEXT CHECK (phase IN ('before','during','after')),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS requester_confirmed_at TIMESTAMPTZ;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS requester_confirmed_by TEXT REFERENCES users(id);
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS requester_confirmed_name TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS requester_confirmation_note TEXT;

CREATE INDEX IF NOT EXISTS idx_item_balances_location ON item_balances(location_id);
CREATE INDEX IF NOT EXISTS idx_inventory_ledger_item ON inventory_ledger(item_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_ledger_wo ON inventory_ledger(work_order_id) WHERE work_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_work_order_parts_wo ON work_order_parts(work_order_id);
CREATE INDEX IF NOT EXISTS idx_work_order_costs_wo ON work_order_costs(work_order_id) WHERE voided_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_work_order_files_wo ON work_order_files(work_order_id) WHERE deleted_at IS NULL;

INSERT INTO warehouses(id, code, name) VALUES ('wh-main','MAIN','انبار مرکزی')
ON CONFLICT(id) DO NOTHING;
INSERT INTO storage_locations(id, warehouse_id, code, name) VALUES ('loc-main','wh-main','A-01','قفسه اصلی')
ON CONFLICT(id) DO NOTHING;

INSERT INTO role_permissions(role, permission) VALUES
  ('mgr','inventory.view'),('mgr','inventory.edit'),('mgr','inventory.receive'),('mgr','inventory.issue'),
  ('mgr','inventory.reserve'),('mgr','inventory.consume'),('mgr','inventory.return'),('mgr','inventory.archive'),
  ('mgr','cost.view'),('mgr','cost.create'),('mgr','work_order.attach'),('mgr','work_order.confirm'),
  ('planner','inventory.view'),('planner','cost.view'),('planner','cost.create'),('planner','work_order.attach'),('planner','work_order.confirm'),
  ('store','inventory.receive'),('store','inventory.issue'),('store','inventory.reserve'),('store','inventory.consume'),
  ('store','inventory.return'),('store','inventory.archive'),('store','cost.view'),('store','work_order.attach'),
  ('tech','inventory.view'),('tech','inventory.reserve'),('tech','inventory.consume'),('tech','work_order.attach'),
  ('op','inventory.view'),('op','work_order.confirm'),
  ('hse','inventory.view'),('cal','inventory.view')
ON CONFLICT(role, permission) DO NOTHING;

CREATE OR REPLACE FUNCTION reject_inventory_ledger_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'LEDGER_IMMUTABLE' USING ERRCODE = '55000';
END $$;

DROP TRIGGER IF EXISTS inventory_ledger_immutable ON inventory_ledger;
CREATE TRIGGER inventory_ledger_immutable
BEFORE UPDATE OR DELETE ON inventory_ledger
FOR EACH ROW EXECUTE FUNCTION reject_inventory_ledger_mutation();

COMMIT;

-- Module registry and numbered migration bookkeeping.
-- Additive and idempotent: no historical row is deleted or rewritten.
-- A new module is not inserted here from the network. Enablement of the
-- signed catalog is the only state stored in the database.

BEGIN;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  backup_checksum TEXT NOT NULL,
  backup_path TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_modules (
  id TEXT PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT true,
  row_version INTEGER NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO app_modules(id, enabled) VALUES
  ('equipment', true),
  ('requests', true),
  ('work_orders', true),
  ('pm', true),
  ('inventory', true)
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Selene equipment-intake conversations. File bytes are not stored.
-- Additive and idempotent.

BEGIN;

CREATE TABLE IF NOT EXISTS equipment_import_sessions (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL,
  equipment_id TEXT,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_equipment_import_sessions_user
  ON equipment_import_sessions(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS equipment_import_messages (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES equipment_import_sessions(id),
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  body TEXT NOT NULL,
  attachment JSONB,
  draft JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_equipment_import_messages_session
  ON equipment_import_messages(session_id, created_at);

UPDATE ai_provider_policies
SET allowed_purposes = allowed_purposes || '["equipment_intake"]'::jsonb
WHERE provider IN ('deepseek', 'local')
  AND NOT (allowed_purposes @> '["equipment_intake"]'::jsonb);

COMMIT;

-- Legacy equipment permission key and controlled Selene actions.
BEGIN;

INSERT INTO role_permissions(role, permission, granted, created_at)
SELECT role,
       CASE WHEN permission = 'tree' THEN 'equipment' ELSE 'equipment.' || substr(permission, 6) END,
       granted,
       created_at
FROM role_permissions
WHERE permission = 'tree' OR permission LIKE 'tree.%'
ON CONFLICT (role, permission) DO UPDATE
SET granted = role_permissions.granted OR EXCLUDED.granted;

DELETE FROM role_permissions
WHERE permission = 'tree' OR permission LIKE 'tree.%';

CREATE TABLE IF NOT EXISTS selene_action_drafts (
  id UUID PRIMARY KEY,
  action_type TEXT NOT NULL,
  destination TEXT NOT NULL,
  proposed JSONB NOT NULL,
  source JSONB NOT NULL,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  confidence NUMERIC,
  missing_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  conflicting_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL,
  record_version BIGINT,
  target_id TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  row_version BIGINT NOT NULL DEFAULT 1,
  CONSTRAINT selene_action_drafts_status CHECK (status IN ('incomplete', 'conflict', 'pending', 'rejected', 'executed'))
);

CREATE INDEX IF NOT EXISTS idx_selene_action_drafts_user
  ON selene_action_drafts(created_by, updated_at DESC);

CREATE TABLE IF NOT EXISTS selene_action_confirmations (
  id UUID PRIMARY KEY,
  draft_id UUID NOT NULL REFERENCES selene_action_drafts(id),
  user_id TEXT NOT NULL,
  record_version BIGINT,
  request_id TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_selene_action_request
  ON selene_action_confirmations(request_id)
  WHERE request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_selene_action_confirmations_draft
  ON selene_action_confirmations(draft_id, created_at DESC);

COMMIT;

-- Guided request/work-order wizards, server-side drafts and secure request files.
-- This mirrors migration 013_guided_work_wizards.sql and does not alter the
-- existing requests table, API path, request permissions or controlled paper form.
BEGIN;

CREATE TABLE IF NOT EXISTS maintenance_wizard_drafts (
  id UUID PRIMARY KEY,
  wizard_type TEXT NOT NULL CHECK (wizard_type IN ('request','work_order')),
  draft JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(draft) = 'object'),
  step_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','cancelled')),
  target_entity_type TEXT,
  target_entity_id TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT REFERENCES users(id),
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_maintenance_wizard_drafts_owner
  ON maintenance_wizard_drafts(created_by, wizard_type, updated_at DESC)
  WHERE deleted_at IS NULL;

ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS failure_type TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS probable_causes JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS confirmed_root_cause TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS recommended_action TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS performed_action TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS required_parts JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS permit_status TEXT NOT NULL DEFAULT 'not_required';
UPDATE work_orders w SET permit_status=CASE WHEN p.status='active' AND p.approved_at IS NOT NULL
    AND (p.from_at IS NULL OR p.from_at<=now()) AND (p.to_at IS NULL OR p.to_at>=now()) THEN 'issued' ELSE 'pending_issuance' END,
  updated_at=now(),row_version=row_version+1
  FROM permits p WHERE w.ptw IS TRUE AND w.ptw_id=p.id AND w.permit_status='not_required';
UPDATE work_orders SET permit_status='pending_issuance',updated_at=now(),row_version=row_version+1
  WHERE ptw IS TRUE AND permit_status='not_required';
DO $$ BEGIN
  ALTER TABLE work_orders ADD CONSTRAINT work_orders_permit_status_check
    CHECK (permit_status IN ('not_required','pending_issuance','issued'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS request_files (
  id UUID PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id),
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  media_type TEXT NOT NULL,
  byte_size BIGINT NOT NULL CHECK (byte_size > 0),
  sha256 TEXT NOT NULL,
  upload_token UUID,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT REFERENCES users(id),
  row_version BIGINT NOT NULL DEFAULT 1 CHECK (row_version >= 1),
  deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_request_files_request
  ON request_files(request_id, created_at DESC)
  WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_request_files_upload_token
  ON request_files(request_id, upload_token)
  WHERE upload_token IS NOT NULL;

COMMIT;

-- Equipment V2 Phase 2: internal equipment structure permissions and indexes.
-- Mirrors migrations/015_digital_equipment_structure.sql. Additive and idempotent:
-- structure nodes reuse assets rows (type='eq'); canonical depth-based kind is kept in
-- ext->>'structureKind'. Existing ext->>'nodeKind' remains the registry classification so legacy
-- equipment rows can keep their comprehensive-list visibility. Structural profile fields live
-- in assets.ext (componentType, partNumber, brand, manufacturer, technicalSpecification,
-- structureNotes, requiredQuantity, inventoryItemId).

BEGIN;

INSERT INTO role_permissions(role, permission) VALUES
  ('mgr','equipment.structure.view'),
  ('mgr','equipment.structure.create'),
  ('mgr','equipment.structure.update'),
  ('mgr','equipment.structure.move'),
  ('mgr','equipment.structure.move_cross_equipment'),
  ('mgr','equipment.structure.archive'),
  ('mgr','equipment.structure.suggest'),
  ('mgr','equipment.structure.approve_ai'),
  ('planner','equipment.structure.view'),
  ('planner','equipment.structure.create'),
  ('planner','equipment.structure.update'),
  ('planner','equipment.structure.move'),
  ('planner','equipment.structure.suggest'),
  ('store','equipment.structure.view'),
  ('op','equipment.structure.view'),
  ('hse','equipment.structure.view'),
  ('cal','equipment.structure.view')
ON CONFLICT (role, permission) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_assets_structure_parent
  ON assets(parent, sort_order, name)
  WHERE deleted_at IS NULL AND type='eq';

CREATE INDEX IF NOT EXISTS idx_assets_structure_kind
  ON assets((COALESCE(ext->>'nodeKind','equipment')), parent)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_assets_structure_inventory_item
  ON assets((ext->>'inventoryItemId'))
  WHERE deleted_at IS NULL AND ext->>'inventoryItemId' IS NOT NULL;

COMMIT;

-- Equipment V2 Phase 2 correction: backfill ext->>'nodeKind' for legacy equipment records.
-- Mirrors migrations/016_structure_root_equipment_backfill.sql. Additive, re-runnable and
-- non-destructive: only a missing/empty nodeKind key is filled on real assets rows with
-- type='eq' that have no equipment ancestor; existing values, parents and history are preserved.

BEGIN;

WITH RECURSIVE equipment_ancestry AS (
  SELECT a.id,
         a.parent,
         NULLIF(a.ext->>'nodeKind','') AS node_kind,
         0 AS depth,
         ARRAY[a.id]::text[] AS path,
         false AS has_equipment_ancestor
  FROM assets a
  WHERE a.type='eq' AND a.deleted_at IS NULL AND NULLIF(a.ext->>'nodeKind','') IS NULL
  UNION ALL
  SELECT p.id,
         p.parent,
         NULLIF(p.ext->>'nodeKind',''),
         equipment_ancestry.depth+1,
         equipment_ancestry.path||p.id,
         equipment_ancestry.has_equipment_ancestor
           OR (p.type='eq' AND NOT p.id=ANY(equipment_ancestry.path))
  FROM assets p
  JOIN equipment_ancestry ON equipment_ancestry.parent=p.id
  WHERE equipment_ancestry.depth<64 AND NOT p.id=ANY(equipment_ancestry.path)
), root_equipment AS (
  SELECT DISTINCT equipment_ancestry.id
  FROM equipment_ancestry
  WHERE equipment_ancestry.node_kind IS NULL
    AND equipment_ancestry.has_equipment_ancestor=false
)
UPDATE assets
SET ext=COALESCE(assets.ext,'{}'::jsonb) || jsonb_build_object('nodeKind','equipment'),
    updated_at=now()
FROM root_equipment
WHERE assets.id=root_equipment.id
  AND assets.type='eq'
  AND assets.deleted_at IS NULL
  AND NULLIF(assets.ext->>'nodeKind','') IS NULL;

CREATE INDEX IF NOT EXISTS idx_assets_structure_root_equipment
  ON assets((COALESCE(NULLIF(ext->>'nodeKind',''),'equipment')), parent)
  WHERE deleted_at IS NULL AND type='eq';

COMMIT;

-- Repair canonical structure kinds for the unique B1BT equipment tree.
--
-- The B1BT code is used only to identify the root. Every row below that root is selected by its
-- real assets.id/parent chain, and its canonical kind comes only from its relative depth. Display
-- names and descendant codes are never used for classification. Disconnected rows are not guessed
-- into this scope; only rows with a proven parent chain from B1BT can be repaired.
--
-- A duplicate/missing root, cycle, depth-four row, or broken chain aborts this migration. Existing
-- wrong non-empty structureKind values are intentionally repaired. The update changes only
-- ext.structureKind, row_version, and updated_at; all identity, relationship, history, and other
-- extension fields remain untouched. A second run is a no-op because already-canonical rows are
-- excluded by IS DISTINCT FROM.

BEGIN;

DO $migration_017_scope_guard$
DECLARE
  root_count bigint;
  root_identifier assets.id%TYPE;
  invalid_scope boolean;
  broken_parent_chain boolean;
BEGIN
  SELECT count(*) INTO root_count
  FROM assets AS root
  WHERE root.code='B1BT' AND root.type='eq' AND root.deleted_at IS NULL;

  IF root_count <> 1 THEN
    RAISE EXCEPTION 'Migration 017 requires exactly one active B1BT equipment root; found %', root_count
      USING ERRCODE='P0001';
  END IF;

  SELECT root.id INTO root_identifier
  FROM assets AS root
  WHERE root.code='B1BT' AND root.type='eq' AND root.deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Migration 017 could not lock the active B1BT equipment root'
      USING ERRCODE='P0001';
  END IF;

  WITH RECURSIVE structure AS (
    SELECT root.id AS root_id,root.id,root.parent,root.type,0::integer AS depth,
           ARRAY[root.id]::text[] AS path,false AS cycle
    FROM assets AS root
    WHERE root.id=root_identifier
    UNION ALL
    SELECT structure.root_id,child.id,child.parent,child.type,structure.depth+1,
           structure.path||child.id,child.id=ANY(structure.path)
    FROM assets AS child
    JOIN structure ON child.parent=structure.id
    WHERE child.type='eq'
      AND structure.depth<4
      AND NOT structure.cycle
  )
  SELECT
    EXISTS(SELECT 1 FROM structure WHERE cycle OR depth>3),
    EXISTS(
      SELECT 1
      FROM structure AS child
      LEFT JOIN structure AS parent
        ON parent.root_id=child.root_id
       AND parent.id=child.parent
       AND parent.depth=child.depth-1
      WHERE child.depth>0
        AND (parent.id IS NULL OR cardinality(child.path)<>child.depth+1)
    )
  INTO invalid_scope,broken_parent_chain;

  IF invalid_scope THEN
    RAISE EXCEPTION 'Migration 017 rejected the B1BT tree: cycle or depth greater than three'
      USING ERRCODE='P0001';
  END IF;

  IF broken_parent_chain THEN
    RAISE EXCEPTION 'Migration 017 rejected the B1BT tree: broken parent chain'
      USING ERRCODE='P0001';
  END IF;
END
$migration_017_scope_guard$;

WITH RECURSIVE root_equipment AS (
  SELECT root.id,root.code,root.parent,root.type,root.ext
  FROM assets AS root
  WHERE root.code='B1BT'
    AND root.type='eq'
    AND root.deleted_at IS NULL
    AND (SELECT count(*) FROM assets AS duplicate_root
         WHERE duplicate_root.code='B1BT'
           AND duplicate_root.type='eq'
           AND duplicate_root.deleted_at IS NULL)=1
), structure AS (
  SELECT root.id AS root_id,root.id,root.parent,root.type,root.ext,
         0::integer AS depth,ARRAY[root.id]::text[] AS path,false AS cycle
  FROM root_equipment AS root
  UNION ALL
  SELECT structure.root_id,child.id,child.parent,child.type,child.ext,
         structure.depth+1,structure.path||child.id,child.id=ANY(structure.path)
  FROM assets AS child
  JOIN structure ON child.parent=structure.id
  WHERE child.type='eq'
    AND structure.depth<4
    AND NOT structure.cycle
), proposed AS (
  SELECT node.id,
         CASE node.depth
           WHEN 0 THEN 'equipment'
           WHEN 1 THEN 'subsystem'
           WHEN 2 THEN 'main-component'
           WHEN 3 THEN 'sub-component'
         END AS canonical_kind
  FROM structure AS node
  WHERE node.type='eq'
    AND node.depth BETWEEN 0 AND 3
    AND NOT node.cycle
)
UPDATE assets AS target
SET ext=COALESCE(target.ext,'{}'::jsonb)||jsonb_build_object('structureKind',proposed.canonical_kind),
    row_version=target.row_version+1,
    updated_at=now()
FROM proposed
WHERE target.id=proposed.id
  AND target.type='eq'
  AND NULLIF(target.ext->>'structureKind','') IS DISTINCT FROM proposed.canonical_kind;

COMMIT;

-- Phase 3-A: PM schedule integrity, occurrence ledger and idempotent PM work orders.
-- Additive and rerunnable. Apply only through the existing backup-gated update service.
BEGIN;

ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS code TEXT;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS schedule_basis TEXT;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS first_due_at TIMESTAMPTZ;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS next_due_at TIMESTAMPTZ;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS tolerance_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS estimated_duration_minutes INTEGER;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS required_skill TEXT;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS required_personnel INTEGER;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS required_tools JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS required_parts JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS safety_requirements JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS loto_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS ptw_required BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS instructions TEXT;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS last_completed_at TIMESTAMPTZ;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS archived_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS archive_reason TEXT;
ALTER TABLE pm_plans ADD COLUMN IF NOT EXISTS provenance_status TEXT NOT NULL DEFAULT 'legacy_unverified';

ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS occurrence_id TEXT;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS source_ref TEXT;

CREATE TABLE IF NOT EXISTS pm_occurrences (
  id TEXT PRIMARY KEY,
  pm_plan_id TEXT NOT NULL,
  equipment_id TEXT NOT NULL,
  period_key TEXT NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  due_meter_value NUMERIC,
  status TEXT NOT NULL DEFAULT 'scheduled',
  generated_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  cancellation_reason TEXT,
  completion_source TEXT,
  provenance_status TEXT NOT NULL DEFAULT 'verified',
  row_version BIGINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by TEXT,
  updated_by TEXT,
  CONSTRAINT pm_occurrences_pm_plan_fk FOREIGN KEY (pm_plan_id) REFERENCES pm_plans(id),
  CONSTRAINT pm_occurrences_equipment_fk FOREIGN KEY (equipment_id) REFERENCES assets(id),
  CONSTRAINT pm_occurrences_created_by_fk FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT pm_occurrences_updated_by_fk FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT pm_occurrences_status_check CHECK (status IN (
    'scheduled','due','overdue','work_order_generated','in_progress','completed','cancelled','skipped'
  )),
  CONSTRAINT pm_occurrences_row_version_check CHECK (row_version >= 1)
);

-- Additive completion of an earlier partial rollout. Fresh installs already have these columns.
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS id TEXT;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS pm_plan_id TEXT;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS equipment_id TEXT;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS period_key TEXT;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS due_meter_value NUMERIC;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'scheduled';
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS generated_at TIMESTAMPTZ;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS completion_source TEXT;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS provenance_status TEXT NOT NULL DEFAULT 'verified';
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS row_version BIGINT NOT NULL DEFAULT 1;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS created_by TEXT;
ALTER TABLE pm_occurrences ADD COLUMN IF NOT EXISTS updated_by TEXT;

DO $migration_018_occurrence_integrity$
BEGIN
  IF EXISTS (SELECT 1 FROM pm_occurrences WHERE id IS NULL OR pm_plan_id IS NULL OR equipment_id IS NULL OR period_key IS NULL OR due_at IS NULL) THEN
    RAISE EXCEPTION 'Migration 018 found incomplete PM occurrence rows; inspect them read-only before retrying'
      USING ERRCODE='P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM pm_occurrences GROUP BY id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Migration 018 found duplicate PM occurrence ids; inspect them read-only before retrying'
      USING ERRCODE='P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='pm_occurrences'::regclass AND contype='p'
  ) THEN
    ALTER TABLE pm_occurrences ADD CONSTRAINT pm_occurrences_pkey PRIMARY KEY(id);
  END IF;
  ALTER TABLE pm_occurrences ALTER COLUMN id SET NOT NULL;
  ALTER TABLE pm_occurrences ALTER COLUMN pm_plan_id SET NOT NULL;
  ALTER TABLE pm_occurrences ALTER COLUMN equipment_id SET NOT NULL;
  ALTER TABLE pm_occurrences ALTER COLUMN period_key SET NOT NULL;
  ALTER TABLE pm_occurrences ALTER COLUMN due_at SET NOT NULL;

  IF EXISTS (SELECT 1 FROM pm_occurrences WHERE status NOT IN (
    'scheduled','due','overdue','work_order_generated','in_progress','completed','cancelled','skipped'
  )) THEN
    RAISE EXCEPTION 'Migration 018 found an unknown PM occurrence status; inspect it read-only before retrying'
      USING ERRCODE='P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='pm_occurrences'::regclass AND conname='pm_occurrences_status_check') THEN
    ALTER TABLE pm_occurrences ADD CONSTRAINT pm_occurrences_status_check CHECK (status IN (
      'scheduled','due','overdue','work_order_generated','in_progress','completed','cancelled','skipped'
    ));
  END IF;
  IF EXISTS (SELECT 1 FROM pm_occurrences WHERE row_version < 1) THEN
    RAISE EXCEPTION 'Migration 018 found an invalid PM occurrence row_version; inspect it read-only before retrying'
      USING ERRCODE='P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='pm_occurrences'::regclass AND conname='pm_occurrences_row_version_check') THEN
    ALTER TABLE pm_occurrences ADD CONSTRAINT pm_occurrences_row_version_check CHECK (row_version >= 1);
  END IF;
  IF EXISTS (SELECT 1 FROM pm_occurrences GROUP BY pm_plan_id,period_key HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Migration 018 found duplicate PM plan/period occurrences; inspect them read-only before retrying'
      USING ERRCODE='P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM work_orders w LEFT JOIN pm_occurrences o ON o.id=w.occurrence_id
             WHERE w.occurrence_id IS NOT NULL AND o.id IS NULL) THEN
    RAISE EXCEPTION 'Migration 018 found work_orders.occurrence_id values without an occurrence; inspect them read-only before retrying'
      USING ERRCODE='P0001';
  END IF;
END
$migration_018_occurrence_integrity$;

DO $migration_018_occurrence_foreign_keys$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='pm_occurrences'::regclass AND conname='pm_occurrences_pm_plan_fk') THEN
    ALTER TABLE pm_occurrences ADD CONSTRAINT pm_occurrences_pm_plan_fk FOREIGN KEY (pm_plan_id) REFERENCES pm_plans(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='pm_occurrences'::regclass AND conname='pm_occurrences_equipment_fk') THEN
    ALTER TABLE pm_occurrences ADD CONSTRAINT pm_occurrences_equipment_fk FOREIGN KEY (equipment_id) REFERENCES assets(id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='pm_occurrences'::regclass AND conname='pm_occurrences_created_by_fk') THEN
    ALTER TABLE pm_occurrences ADD CONSTRAINT pm_occurrences_created_by_fk FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='pm_occurrences'::regclass AND conname='pm_occurrences_updated_by_fk') THEN
    ALTER TABLE pm_occurrences ADD CONSTRAINT pm_occurrences_updated_by_fk FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='work_orders'::regclass AND conname='work_orders_occurrence_fk') THEN
    ALTER TABLE work_orders ADD CONSTRAINT work_orders_occurrence_fk FOREIGN KEY (occurrence_id) REFERENCES pm_occurrences(id);
  END IF;
END
$migration_018_occurrence_foreign_keys$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_pm_occurrences_plan_period_unique
  ON pm_occurrences(pm_plan_id,period_key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_work_orders_occurrence_unique
  ON work_orders(occurrence_id) WHERE occurrence_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_pm_plans_active_asset_code_unique
  ON pm_plans(asset_id,code)
  WHERE code IS NOT NULL AND archived_at IS NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_pm_occurrences_plan ON pm_occurrences(pm_plan_id);
CREATE INDEX IF NOT EXISTS idx_pm_occurrences_equipment ON pm_occurrences(equipment_id);
CREATE INDEX IF NOT EXISTS idx_pm_occurrences_due_at ON pm_occurrences(due_at);
CREATE INDEX IF NOT EXISTS idx_pm_occurrences_status ON pm_occurrences(status);
CREATE INDEX IF NOT EXISTS idx_pm_plans_archived ON pm_plans(archived_at) WHERE archived_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pm_plans_next_due ON pm_plans(next_due_at) WHERE archived_at IS NULL AND deleted_at IS NULL;

-- Legacy interval_days is explicitly a calendar interval. A historical last_run is not evidence.
UPDATE pm_plans
SET schedule_basis='calendar'
WHERE schedule_basis IS NULL AND (interval_days > 0 OR first_due_at IS NOT NULL);

-- A soft archive written by the prior API remains restorable; its unknown reason remains NULL.
UPDATE pm_plans
SET archived_at=deleted_at,
    archived_by=COALESCE(archived_by,updated_by)
WHERE deleted_at IS NOT NULL AND archived_at IS NULL;

-- Only a completed/closed PM work order with a valid end timestamp and report is trusted.
WITH parsed_completion AS (
  SELECT w.pm_id,
    CASE
      WHEN (w.times->>'end') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}:?[0-9]{2})$'
       AND NULLIF(btrim(w.report->>'text'),'') IS NOT NULL
      THEN (w.times->>'end')::timestamptz
      ELSE NULL
    END AS completed_at
  FROM work_orders w
  JOIN pm_plans p ON p.id=w.pm_id
  WHERE w.pm_id IS NOT NULL
    AND w.status IN ('done','closed','completed')
), verified_completion AS (
  SELECT DISTINCT ON (pm_id) pm_id,completed_at
  FROM parsed_completion
  WHERE completed_at IS NOT NULL AND completed_at <= now()
  ORDER BY pm_id,completed_at DESC
)
UPDATE pm_plans p
SET last_completed_at=verified_completion.completed_at,
    last_run=verified_completion.completed_at,
    next_due_at=CASE
      WHEN p.schedule_basis='calendar' AND p.interval_days > 0
        THEN verified_completion.completed_at+(p.interval_days||' days')::interval
      ELSE NULL
    END,
    provenance_status='verified',
    updated_at=now(),
    row_version=p.row_version+1
FROM verified_completion
WHERE p.id=verified_completion.pm_id
  AND p.last_completed_at IS NULL
  AND (
    p.last_run IS DISTINCT FROM verified_completion.completed_at
    OR p.next_due_at IS DISTINCT FROM CASE
      WHEN p.schedule_basis='calendar' AND p.interval_days > 0
        THEN verified_completion.completed_at+(p.interval_days||' days')::interval
      ELSE NULL
    END
    OR p.provenance_status IS DISTINCT FROM 'verified'
  );

-- Do not infer a completion from legacy last_run. Keep the raw value for audit context,
-- mark it unverified, and leave next_due_at at an explicit first_due_at only when supplied.
UPDATE pm_plans p
SET last_completed_at=NULL,
    next_due_at=p.first_due_at,
    provenance_status='legacy_unverified',
    updated_at=now(),
    row_version=p.row_version+1
WHERE p.last_completed_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM work_orders w
    WHERE w.pm_id=p.id AND w.status IN ('done','closed','completed')
      AND NULLIF(btrim(w.report->>'text'),'') IS NOT NULL
      AND (w.times->>'end') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}:?[0-9]{2})$'
  )
  AND (
    p.next_due_at IS DISTINCT FROM p.first_due_at
    OR p.provenance_status IS DISTINCT FROM 'legacy_unverified'
  );

DO $migration_018_pm_code_guard$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pm_plans
    WHERE asset_id IS NOT NULL
      AND code IS NOT NULL
      AND archived_at IS NULL
      AND deleted_at IS NULL
    GROUP BY asset_id,code
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Migration 018 found duplicate active PM codes for an asset; inspect pm_plans read-only before retrying'
      USING ERRCODE='P0001';
  END IF;
END
$migration_018_pm_code_guard$;

INSERT INTO role_permissions(role,permission) VALUES
  ('mgr','pm.restore'),('mgr','pm.schedule'),
  ('planner','pm.restore'),('planner','pm.schedule')
ON CONFLICT(role,permission) DO NOTHING;

COMMIT;

-- Mission D4 / Phase 3: critical spare parts lifecycle in the equipment dossier.
-- Additive and idempotent only: existing asset_spare_parts links keep their data and gain
-- optimistic-concurrency + soft-archive (حذف نرم) lifecycle columns. No row is removed or
-- rewritten, no inventory item is created, and stock stays in item_balances/inventory_ledger.

BEGIN;

ALTER TABLE asset_spare_parts ADD COLUMN IF NOT EXISTS row_version BIGINT NOT NULL DEFAULT 1;
ALTER TABLE asset_spare_parts ADD COLUMN IF NOT EXISTS created_by TEXT REFERENCES users(id);
ALTER TABLE asset_spare_parts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
ALTER TABLE asset_spare_parts ADD COLUMN IF NOT EXISTS updated_by TEXT REFERENCES users(id);
ALTER TABLE asset_spare_parts ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
ALTER TABLE asset_spare_parts ADD COLUMN IF NOT EXISTS deleted_by TEXT REFERENCES users(id);
ALTER TABLE asset_spare_parts ADD COLUMN IF NOT EXISTS delete_reason TEXT;

INSERT INTO role_permissions(role, permission) VALUES
  ('mgr','equipment.spares.view'),
  ('mgr','equipment.spares.create'),
  ('mgr','equipment.spares.update'),
  ('mgr','equipment.spares.archive'),
  ('mgr','equipment.spares.suggest'),
  ('mgr','equipment.spares.approve_ai'),
  ('planner','equipment.spares.view'),
  ('planner','equipment.spares.create'),
  ('planner','equipment.spares.update'),
  ('planner','equipment.spares.suggest'),
  ('store','equipment.spares.view'),
  ('op','equipment.spares.view'),
  ('hse','equipment.spares.view'),
  ('cal','equipment.spares.view')
ON CONFLICT (role, permission) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_asset_spare_parts_active
  ON asset_spare_parts(asset_id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_asset_spare_parts_item
  ON asset_spare_parts(item_id);

COMMIT;

-- Version-bound Selene confirmations and per-command review evidence. No asset backfill.
BEGIN;
ALTER TABLE selene_action_confirmations ADD COLUMN IF NOT EXISTS draft_version bigint;
ALTER TABLE selene_action_confirmations ADD COLUMN IF NOT EXISTS state_hash text;
ALTER TABLE audit_x ADD COLUMN IF NOT EXISTS review jsonb;
COMMIT;
BEGIN;
CREATE TABLE IF NOT EXISTS dossier_documents (
  id UUID PRIMARY KEY,
  equipment_id TEXT NOT NULL REFERENCES assets(id),
  target_id TEXT REFERENCES assets(id),
  code TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  validity TEXT NOT NULL CHECK (validity IN ('unverified','valid','obsolete')),
  original_name TEXT NOT NULL,
  media_type TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  body BYTEA NOT NULL CHECK (octet_length(body) BETWEEN 1 AND 12582912),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(equipment_id,code,version)
);
CREATE INDEX IF NOT EXISTS dossier_documents_equipment_newest ON dossier_documents(equipment_id,created_at DESC);

CREATE TABLE IF NOT EXISTS dossier_records (
  id UUID PRIMARY KEY,
  equipment_id TEXT NOT NULL REFERENCES assets(id),
  target_id TEXT REFERENCES assets(id),
  kind TEXT NOT NULL CHECK (kind IN ('measurement','calibration','risk')),
  recorded_at TIMESTAMPTZ NOT NULL,
  evidence_id UUID REFERENCES dossier_documents(id),
  details JSONB NOT NULL CHECK (jsonb_typeof(details)='object'),
  row_version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dossier_records_equipment_history ON dossier_records(equipment_id,kind,recorded_at DESC);

CREATE TABLE IF NOT EXISTS dossier_lifecycle (
  equipment_id TEXT PRIMARY KEY REFERENCES assets(id),
  details JSONB NOT NULL CHECK (jsonb_typeof(details)='object'),
  row_version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMIT;
