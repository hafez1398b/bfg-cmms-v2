-- Additive registry. Historical evidence is not an official work order, failure or inventory movement.
CREATE TABLE bfg_supplier_registry (
  code text PRIMARY KEY CHECK (code ~ '^[0-9]{2}$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 300),
  specialty text,
  contact_name text,
  phone text,
  city text,
  address text,
  email text,
  kind text NOT NULL CHECK (kind IN ('unclassified','goods','service','both','placeholder')),
  contractor_id text UNIQUE REFERENCES contractors(id) ON DELETE SET NULL,
  source_payload jsonb NOT NULL CHECK (jsonb_typeof(source_payload)='object'),
  review_state text NOT NULL DEFAULT 'pending_review' CHECK (review_state IN ('pending_review','verified')),
  notes text NOT NULL DEFAULT '',
  row_version bigint NOT NULL DEFAULT 1 CHECK (row_version>=1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text REFERENCES users(id) ON DELETE SET NULL,
  CHECK ((code='30')=(kind='placeholder')),
  CHECK (kind<>'placeholder' OR contractor_id IS NULL),
  CHECK (review_state<>'verified' OR kind<>'unclassified')
);
CREATE TABLE bfg_supplier_source_rows (
  source_table text NOT NULL CHECK (source_table IN ('supplier','WorkingField','SupplierFiledWorking','RepresentativeSupplier','Tel','equipment supplier','Spare part supplier','FailureSupplierTa','Failure')),
  source_key text NOT NULL,
  supplier_code text REFERENCES bfg_supplier_registry(code) ON DELETE RESTRICT,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object'),
  source_export_sha256 text NOT NULL CHECK (source_export_sha256 ~ '^[0-9a-f]{64}$'),
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(source_table,source_key)
);
CREATE INDEX bfg_supplier_source_code_idx ON bfg_supplier_source_rows(supplier_code,source_table);
CREATE TABLE bfg_supplier_links (
  id text PRIMARY KEY,
  supplier_code text NOT NULL REFERENCES bfg_supplier_registry(code) ON DELETE RESTRICT,
  target_kind text NOT NULL CHECK (target_kind IN ('equipment','part')),
  source_target_code text NOT NULL,
  source_keys jsonb NOT NULL CHECK (jsonb_typeof(source_keys)='array' AND jsonb_array_length(source_keys)>0),
  asset_id text REFERENCES assets(id) ON DELETE SET NULL,
  item_id text REFERENCES items(id) ON DELETE SET NULL,
  review_state text NOT NULL DEFAULT 'pending_review' CHECK (review_state IN ('pending_review','confirmed','rejected')),
  notes text NOT NULL DEFAULT '',
  row_version bigint NOT NULL DEFAULT 1 CHECK (row_version>=1),
  updated_by text REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(supplier_code,target_kind,source_target_code),
  CHECK ((target_kind='equipment' AND item_id IS NULL) OR (target_kind='part' AND asset_id IS NULL))
);
CREATE INDEX bfg_supplier_links_asset_idx ON bfg_supplier_links(asset_id);
CREATE INDEX bfg_supplier_links_item_idx ON bfg_supplier_links(item_id);
CREATE VIEW bfg_supplier_link_status AS
SELECT l.*,r.name AS supplier_name,r.kind AS supplier_kind,
  coalesce(a.code,i.code) AS target_code,coalesce(a.name,i.name) AS target_name,
  CASE WHEN l.source_target_code IN ('','.') THEN 'invalid_code'
       WHEN c.active_count>1 THEN 'ambiguous'
       WHEN c.active_count=0 AND c.all_count>0 THEN 'inactive_or_archived'
       WHEN c.active_count=0 THEN 'no_match'
       WHEN l.target_kind='equipment' AND a.id IS NOT NULL AND a.is_active AND a.deleted_at IS NULL AND upper(btrim(a.code))=upper(l.source_target_code) THEN 'unique_active'
       WHEN l.target_kind='part' AND i.id IS NOT NULL AND i.deleted_at IS NULL AND upper(btrim(i.code))=upper(l.source_target_code) THEN 'unique_active'
       ELSE 'needs_rematch' END AS match_state
FROM bfg_supplier_links l
JOIN bfg_supplier_registry r ON r.code=l.supplier_code
LEFT JOIN assets a ON a.id=l.asset_id
LEFT JOIN items i ON i.id=l.item_id
CROSS JOIN LATERAL (
 SELECT count(*) AS all_count, count(*) FILTER (WHERE q.active) AS active_count
 FROM (
  SELECT (x.is_active AND x.deleted_at IS NULL) AS active FROM assets x
   WHERE l.target_kind='equipment' AND upper(btrim(x.code))=upper(l.source_target_code)
  UNION ALL
  SELECT (x.deleted_at IS NULL) AS active FROM items x
   WHERE l.target_kind='part' AND upper(btrim(x.code))=upper(l.source_target_code)
 ) q
) c;
