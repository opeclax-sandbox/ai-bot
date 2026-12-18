import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import worker from '../src/index.js';

test('catalog and playback use the current verified rights before checking expiry', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../migrations/rights/0003_video_source_governance.sql', import.meta.url), 'utf8'));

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
    RIGHTS_DB: {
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

test('MacCMS reads the dedicated rights registry with providers disabled by default', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../migrations/rights/0002_hcclip_rights_gate.sql', import.meta.url), 'utf8'));

  const response = await worker.fetch(new Request('https://worker.example/api/maccms'), {
    RIGHTS_DB: {
      prepare: (sql) => ({ all: async () => ({ results: db.prepare(sql).all() }) }),
    },
  });
  assert.equal(response.status, 200);
  const { configured, playbackDefault, providers } = await response.json();
  assert.equal(configured, false);
  assert.equal(playbackDefault, 'locked');
  assert.deepEqual(providers.map(({ id }) => id).sort(), ['apiyutu', 'lbapi9', 'slapibf']);
  assert.ok(providers.every(({ enabled, endpointVerified }) => !enabled && !endpointVerified));
});

test('admin source listing reads RIGHTS_DB when the video database is also bound', async () => {
  const source = { id: 'pending-clip', provider: 'hcclip', status: 'pending_review' };
  const response = await worker.fetch(new Request(
    'https://worker.example/api/admin/video-sources?status=pending_review&provider=hcclip',
    { headers: { authorization: 'Bearer admin' } },
  ), {
    ADMIN_TOKEN: 'admin',
    DB: { prepare() { assert.fail('Source administration reached the video database'); } },
    RIGHTS_DB: {
      prepare(sql) {
        assert.match(sql, /\bFROM video_sources\b/);
        return {
          bind(...args) {
            assert.deepEqual(args, ['pending_review', 'hcclip']);
            return { all: async () => ({ results: [source] }) };
          },
        };
      },
    },
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { items: [source] });
});

test('rights routes report an unavailable binding without falling back to the video database', async () => {
  const DB = { prepare() { assert.fail('Rights route reached the video database'); } };
  for (const [path, error] of [
    ['/api/maccms', 'rights_registry_unavailable'],
    ['/api/video-catalog', 'database_unavailable'],
    ['/api/video-sources/clip/playback', 'database_unavailable'],
    ['/api/admin/video-sources', 'database_unavailable'],
  ]) {
    const response = await worker.fetch(new Request('https://worker.example' + path, {
      headers: { authorization: 'Bearer admin' },
    }), { DB, ADMIN_TOKEN: 'admin' });

    assert.equal(response.status, 503, path);
    assert.equal((await response.json()).error, error, path);
  }
});
