import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import worker from '../src/index.js';

test('catalog and playback use the current verified rights before checking expiry', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../migrations/0003_video_source_governance.sql', import.meta.url), 'utf8'));

  const addSource = db.prepare(`
    INSERT INTO video_sources (id, provider, title, stream_url, status, imported_by)
    VALUES (?, 'hcclip', 'Sample video', 'https://video.example/sample.mp4', 'approved', 'admin')
  `);
  const addRights = db.prepare(`
    INSERT INTO video_rights (
      id, source_id, rights_status, distribution_rights_verified, age_verified, consent_verified,
      distribution_evidence_ref, age_evidence_ref, consent_evidence_ref, verified_by, verified_at, valid_until
    ) VALUES (?, ?, 'verified', 1, 1, 1, 'sample', 'sample', 'sample', 'admin', ?, ?)
  `);
  const old = '2025-01-01 00:00:00';
  const recent = '2025-01-02 00:00:00';
  const now = Date.now();
  const expired = new Date(now - 3600000).toISOString();
  const valid = new Date(now + 3600000).toISOString();

  addSource.run('superseded');
  addRights.run('superseded-new', 'superseded', recent, expired);
  addRights.run('superseded-old', 'superseded', old, valid);
  addSource.run('single');
  addRights.run('single-only', 'single', recent, valid);
  addSource.run('renewed');
  addRights.run('renewed-old', 'renewed', recent, expired);
  addRights.run('renewed-new', 'renewed', recent, valid);
  addSource.run('unsafe-description');
  addRights.run('unsafe-rights', 'unsafe-description', recent, valid);
  db.prepare("UPDATE video_sources SET description='hidden camera' WHERE id='unsafe-description'").run();
  addSource.run('pending');
  db.prepare("UPDATE video_sources SET status='pending_review' WHERE id='pending'").run();
  addRights.run('pending-rights', 'pending', recent, valid);

  const env = {
    DB: {
      prepare(sql) {
        const statement = db.prepare(sql);
        return {
          all: async () => ({ results: statement.all() }),
          bind: (...args) => ({ first: async () => statement.get(...args) }),
        };
      },
    },
  };
  const get = (path) => worker.fetch(new Request('https://worker.example' + path), env);

  const catalog = await get('/api/video-catalog');
  assert.equal(catalog.status, 200);
  assert.deepEqual((await catalog.json()).items.map(({ id }) => id).sort(), ['renewed', 'single']);
  assert.equal((await get('/api/video-sources/superseded/playback')).status, 423);
  assert.equal((await get('/api/video-sources/single/playback')).status, 200);
  assert.equal((await get('/api/video-sources/renewed/playback')).status, 200);
  assert.equal((await get('/api/video-sources/unsafe-description/playback')).status, 423);
  assert.equal((await get('/api/video-sources/pending/playback')).status, 423);
});
