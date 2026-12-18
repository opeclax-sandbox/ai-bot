CREATE TABLE IF NOT EXISTS hcclip_provider_registry (
  provider_id TEXT PRIMARY KEY CHECK (provider_id IN ('apiyutu', 'lbapi9', 'slapibf')),
  display_name TEXT NOT NULL,
  base_url TEXT,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  endpoint_verified INTEGER NOT NULL DEFAULT 0 CHECK (endpoint_verified IN (0, 1)),
  endpoint_verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (enabled = 0 OR (base_url IS NOT NULL AND substr(base_url, 1, 8) = 'https://' AND endpoint_verified = 1))
);

INSERT OR IGNORE INTO hcclip_provider_registry (provider_id, display_name, enabled, endpoint_verified)
VALUES
  ('apiyutu', 'apiyutu.com', 0, 0),
  ('lbapi9', 'lbapi9.com', 0, 0),
  ('slapibf', 'slapibf', 0, 0);

CREATE TABLE IF NOT EXISTS hcclip_item_rights (
  provider_id TEXT NOT NULL,
  provider_video_id TEXT NOT NULL,
  canonical_asset_id TEXT,
  rights_status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (rights_status IN ('pending_review', 'approved', 'rejected')),
  rights_holder TEXT,
  license_reference TEXT,
  rights_evidence_url TEXT,
  performer_age_verified INTEGER NOT NULL DEFAULT 0 CHECK (performer_age_verified IN (0, 1)),
  performer_consent_verified INTEGER NOT NULL DEFAULT 0 CHECK (performer_consent_verified IN (0, 1)),
  rights_expires_at TEXT,
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (provider_id, provider_video_id),
  FOREIGN KEY (provider_id) REFERENCES hcclip_provider_registry(provider_id),
  CHECK (
    rights_status <> 'approved' OR (
      length(trim(coalesce(rights_holder, ''))) > 0 AND
      length(trim(coalesce(license_reference, ''))) > 0 AND
      substr(coalesce(rights_evidence_url, ''), 1, 8) = 'https://' AND
      performer_age_verified = 1 AND
      performer_consent_verified = 1 AND
      length(trim(coalesce(rights_expires_at, ''))) > 0 AND
      length(trim(coalesce(approved_by, ''))) > 0 AND
      approved_at IS NOT NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_hcclip_rights_status
  ON hcclip_item_rights (rights_status, provider_id);
CREATE INDEX IF NOT EXISTS idx_hcclip_rights_canonical
  ON hcclip_item_rights (canonical_asset_id, rights_status);

CREATE TABLE IF NOT EXISTS hcclip_rights_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider_id TEXT NOT NULL,
  provider_video_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
