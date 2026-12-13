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
