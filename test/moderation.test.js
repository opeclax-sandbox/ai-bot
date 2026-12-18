import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moderationResponse } from '../src/moderation.js';

function envWith({ changes = 1, rows = [], total = rows.length } = {}) {
  const calls = [];
  const DB = {
    prepare(sql) {
      const call = { sql, args: [] };
      calls.push(call);
      return {
        bind(...args) { call.args = args; return this; },
        async all() { return { results: rows }; },
        async first() { return { total }; },
        async run() { return { meta: { changes } }; },
      };
    },
  };
  return { ADMIN_TOKEN: 'preview-secret', DB, calls };
}
function request(path, { method = 'GET', token = 'preview-secret', body } = {}) {
  return new Request('https://preview.example' + path, {
    method,
    headers: {
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

test('moderation list requires a bearer token and does not query D1 when unauthorized', async () => {
  const env = envWith();
  const response = await moderationResponse(request('/api/admin/videos', { token: null }), env);
  assert.equal(response.status, 401);
  assert.deepEqual(env.calls, []);
});

test('moderation list defaults to pending and applies bounded pagination', async () => {
  const env = envWith({ rows: [{ id: 'v1', moderation_status: 'pending' }], total: 4 });
  const response = await moderationResponse(request('/api/admin/videos?limit=500&offset=-2'), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.status, 'pending');
  assert.equal(data.limit, 100);
  assert.equal(data.offset, 0);
  assert.equal(data.total, 4);
  assert.equal(data.items[0].moderation_status, 'pending');
  assert.deepEqual(env.calls[0].args, ['pending', 100, 0]);
  assert.deepEqual(env.calls[1].args, ['pending']);
});

test('moderation list supports all statuses without a status filter', async () => {
  const env = envWith({ rows: [], total: 8 });
  const response = await moderationResponse(request('/api/admin/videos?status=all'), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).total, 8);
  assert.deepEqual(env.calls[0].args, [50, 0]);
  assert.deepEqual(env.calls[1].args, []);
});

test('moderation list rejects unknown status filters', async () => {
  const env = envWith();
  const response = await moderationResponse(request('/api/admin/videos?status=queued'), env);
  assert.equal(response.status, 400);
  assert.deepEqual(env.calls, []);
});

test('moderation updates exactly one video to approved or rejected', async () => {
  for (const status of ['approved', 'rejected']) {
    const env = envWith({ changes: 1 });
    const response = await moderationResponse(request('/api/admin/videos/video-123/status', {
      method: 'PATCH', body: { status },
    }), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, id: 'video-123', moderation_status: status });
    assert.equal(env.calls.length, 1);
    assert.equal(env.calls[0].sql, 'UPDATE videos SET moderation_status = ? WHERE id = ?');
    assert.deepEqual(env.calls[0].args, [status, 'video-123']);
  }
});

test('moderation rejects invalid JSON and invalid target states', async () => {
  const env = envWith();
  const malformed = await moderationResponse(new Request('https://preview.example/api/admin/videos/v1/status', {
    method: 'PATCH', headers: { authorization: 'Bearer preview-secret', 'content-type': 'application/json' }, body: '{',
  }), env);
  assert.equal(malformed.status, 400);
  const invalid = await moderationResponse(request('/api/admin/videos/v1/status', {
    method: 'PATCH', body: { status: 'pending' },
  }), env);
  assert.equal(invalid.status, 400);
  assert.deepEqual(env.calls, []);
});

test('moderation returns not_found when the requested video does not exist', async () => {
  const env = envWith({ changes: 0 });
  const response = await moderationResponse(request('/api/admin/videos/missing/status', {
    method: 'PATCH', body: { status: 'approved' },
  }), env);
  assert.equal(response.status, 404);
});
