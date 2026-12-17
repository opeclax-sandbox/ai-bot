import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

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
