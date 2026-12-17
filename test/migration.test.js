import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import worker from '../src/index.js';

const migration = readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8');

function migrate(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(migration);
  return db;
}

test('initial migration supports each video source and can be reapplied without losing rows', (t) => {
  const db = migrate(t);
  const insert = db.prepare(
    'INSERT INTO videos (id, title, source_type, object_key, external_url) VALUES (?, ?, ?, ?, ?)',
  );
  insert.run('clip', 'Received video', 'telegram', 'videos/clip', null);
  insert.run('link', 'Saved link', 'url', null, 'https://video.example/clip');
  insert.run('upload', 'Uploaded video', 'upload', 'videos/upload', null);

  db.exec(migration);
  const rows = db.prepare(
    'SELECT id, source_type, object_key, external_url, created_at FROM videos ORDER BY id',
  ).all();
  assert.deepEqual(rows.map(({ id, source_type, object_key, external_url }) => [
    id, source_type, object_key, external_url,
  ]), [
    ['clip', 'telegram', 'videos/clip', null],
    ['link', 'url', null, 'https://video.example/clip'],
    ['upload', 'upload', 'videos/upload', null],
  ]);
  for (const { created_at } of rows) assert.match(created_at, /^\d{4}-\d{2}-\d{2} /);
  assert.throws(() => insert.run('invalid', 'Unknown source', 'other', null, null), /CHECK constraint failed/);
  assert.throws(() => insert.run('clip', 'Duplicate ID', 'telegram', null, null), /UNIQUE constraint failed/);
});

test('logs receive increasing IDs and timestamps and require content', (t) => {
  const db = migrate(t);
  const insert = db.prepare('INSERT INTO logs (telegram_user_id, user_name, content, reply) VALUES (?, ?, ?, ?)');
  insert.run('42', 'Mai', 'First question', 'First reply');
  insert.run('42', 'Mai', 'Next question', null);

  const [latest, earliest] = db.prepare('SELECT * FROM logs ORDER BY id DESC').all();
  assert.ok(latest.id > earliest.id);
  assert.equal(latest.content, 'Next question');
  assert.equal(latest.reply, null);
  assert.equal(earliest.telegram_user_id, '42');
  assert.equal(earliest.reply, 'First reply');
  assert.match(latest.created_at, /^\d{4}-\d{2}-\d{2} /);
  assert.throws(() => insert.run('42', 'Mai', null, null), /NOT NULL constraint failed/);
});

test('admin overview returns the newest 100 videos and 50 logs from the migrated schema', async (t) => {
  const db = migrate(t);
  const insertVideo = db.prepare(
    'INSERT INTO videos (id, title, source_type, created_at) VALUES (?, ?, ?, ?)',
  );
  // Insert in reverse timestamp order so insertion order cannot satisfy the video query.
  for (let i = 101; i >= 0; i--) {
    const createdAt = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
    insertVideo.run('video-' + i, 'Clip ' + i, 'upload', createdAt);
  }

  const insertLog = db.prepare('INSERT INTO logs (content, created_at) VALUES (?, ?)');
  for (let i = 0; i < 52; i++) insertLog.run('message-' + i, '2026-01-01 00:00:00');

  const response = await worker.fetch(new Request('https://preview.example/api/admin/overview', {
    headers: { authorization: 'Bearer admin' },
  }), {
    ADMIN_TOKEN: 'admin',
    DB: {
      prepare(sql) {
        const statement = db.prepare(sql);
        return { all: async () => ({ results: statement.all() }) };
      },
    },
  });

  assert.equal(response.status, 200);
  const { videos, logs } = await response.json();
  assert.deepEqual(videos.map(({ id }) => id), Array.from({ length: 100 }, (_, i) => 'video-' + (101 - i)));
  assert.deepEqual(logs.map(({ content }) => content), Array.from({ length: 50 }, (_, i) => 'message-' + (51 - i)));
});
