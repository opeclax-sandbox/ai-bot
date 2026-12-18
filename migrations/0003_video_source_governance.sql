PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS video_sources (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('hxx','hcclip','clipviet','kinostream')),
  external_id TEXT,
  canonical_asset_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT,
  thumbnail_url TEXT,
  source_url TEXT,
  stream_url TEXT,
  stream_type TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review','approved','rejected','blocked')),
  imported_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(provider, external_id)
);

CREATE INDEX IF NOT EXISTS idx_video_sources_provider_status
  ON video_sources(provider, status, created_at);
CREATE INDEX IF NOT EXISTS idx_video_sources_canonical_asset
  ON video_sources(canonical_asset_id);

CREATE TABLE IF NOT EXISTS video_source_reviews (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  reviewer_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('approve','reject','request_changes','block')),
  reason TEXT NOT NULL,
  previous_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(source_id) REFERENCES video_sources(id)
);
CREATE INDEX IF NOT EXISTS idx_video_source_reviews_source
  ON video_source_reviews(source_id, created_at);

CREATE TABLE IF NOT EXISTS video_rights (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  rights_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (rights_status IN ('pending','verified','rejected','expired')),
  distribution_rights_verified INTEGER NOT NULL DEFAULT 0 CHECK (distribution_rights_verified IN (0,1)),
  age_verified INTEGER NOT NULL DEFAULT 0 CHECK (age_verified IN (0,1)),
  consent_verified INTEGER NOT NULL DEFAULT 0 CHECK (consent_verified IN (0,1)),
  distribution_evidence_ref TEXT,
  age_evidence_ref TEXT,
  consent_evidence_ref TEXT,
  evidence_notes TEXT,
  verified_by TEXT,
  verified_at TEXT,
  valid_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(source_id) REFERENCES video_sources(id),
  CHECK (
    rights_status <> 'verified' OR (
      distribution_rights_verified = 1 AND age_verified = 1 AND consent_verified = 1
      AND length(trim(coalesce(distribution_evidence_ref,''))) > 0
      AND length(trim(coalesce(age_evidence_ref,''))) > 0
      AND length(trim(coalesce(consent_evidence_ref,''))) > 0
      AND length(trim(coalesce(verified_by,''))) > 0
      AND verified_at IS NOT NULL AND valid_until IS NOT NULL
    )
  )
);
CREATE INDEX IF NOT EXISTS idx_video_rights_source_status
  ON video_rights(source_id, rights_status, valid_until);

CREATE TABLE IF NOT EXISTS video_source_events (
  id TEXT PRIMARY KEY,
  source_id TEXT,
  actor_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'import','update','approve','reject','request_changes','block',
    'rights_verified','rights_revoked','delete'
  )),
  before_json TEXT,
  after_json TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(source_id) REFERENCES video_sources(id)
);
CREATE INDEX IF NOT EXISTS idx_video_source_events_source
  ON video_source_events(source_id, created_at);
