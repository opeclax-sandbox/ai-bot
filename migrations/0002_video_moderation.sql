-- Additive moderation metadata for the shared video catalog.
-- Existing rows retain their current public behavior as "approved".
-- New ingestion paths must explicitly set "pending" in the follow-up API change.
ALTER TABLE videos
  ADD COLUMN moderation_status TEXT NOT NULL DEFAULT 'approved'
  CHECK (moderation_status IN ('pending', 'approved', 'rejected'));

CREATE INDEX IF NOT EXISTS idx_videos_moderation_created
  ON videos(moderation_status, created_at DESC);
