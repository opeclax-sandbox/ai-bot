import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogResponse } from '../src/catalog.js';

function envWith(rows = [], total = rows.length) {
  return {
    ADMIN_TOKEN: 'preview-secret',
    PUBLIC_BASE_URL: 'https://ai-bot-preview.example',
    DB: {
      prepare(sql) {
        return {
          bind(...args) { this.args = args; return this; },
          async all() { return { results: rows }; },
          async first() { return { total }; },
        };
      },
    },
  };
}

test('catalog requires a bearer token', async () => {
  const response = await catalogResponse(new Request('https://preview.example/api/catalog'), envWith());
  assert.equal(response.status, 401);
});

test('catalog returns stable watch and direct playback URLs', async () => {
  const env = envWith([
    { id: 'stored-1', title: 'Stored', source_type: 'telegram', object_key: 'videos/stored-1', external_url: null, content_type: 'video/mp4', size_bytes: 1200, created_at: '2026-12-17' },
    { id: 'external-1', title: 'External', source_type: 'url', object_key: null, external_url: 'https://cdn.example/clip.m3u8?token=x', content_type: null, size_bytes: null, created_at: '2026-12-16' },
    { id: 'unknown-1', title: 'Unknown', source_type: 'url', object_key: null, external_url: 'javascript:alert(1)', content_type: null, size_bytes: null, created_at: '2026-12-15' },
  ], 3);
  const response = await catalogResponse(new Request('https://preview.example/api/catalog?limit=20&offset=0', {
    headers: { authorization: 'Bearer preview-secret' },
  }), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.total, 3);
  assert.equal(data.items[0].playback_url, 'https://ai-bot-preview.example/watch/stored-1');
  assert.equal(data.items[0].direct_url, 'https://ai-bot-preview.example/media/stored-1');
  assert.equal(data.items[1].direct_url, 'https://cdn.example/clip.m3u8?token=x');
  assert.equal(data.items[2].source_url, null);
  assert.equal(data.items[2].playable_directly, false);
});

test('catalog clamps pagination to safe bounds', async () => {
  const env = envWith([], 0);
  const response = await catalogResponse(new Request('https://preview.example/api/catalog?limit=10000&offset=-9', {
    headers: { authorization: 'Bearer preview-secret' },
  }), env);
  const data = await response.json();
  assert.equal(data.limit, 100);
  assert.equal(data.offset, 0);
});


test('catalog resolves supported article pages to direct HLS URLs with a bounded resolve page', async (t) => {
  const source = 'https://51cg1.com/archives/123/';
  const stream = 'https://media.example/clip.m3u8?token=abc';
  const config = JSON.stringify({ video: { url: stream } })
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;');
  const network = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, source);
    assert.equal(options.redirect, 'manual');
    return new Response('<div data-config="' + config + '"></div>');
  });
  const env = envWith([
    { id: 'article-1', title: 'Article', source_type: 'url', object_key: null, external_url: source, created_at: '2026-12-17' },
  ], 1);
  const response = await catalogResponse(new Request('https://preview.example/api/catalog?resolve=1&limit=99', {
    headers: { authorization: 'Bearer preview-secret' },
  }), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.resolve, true);
  assert.equal(data.limit, 10);
  assert.equal(data.items[0].direct_url, stream);
  assert.equal(data.items[0].stream_type, 'hls');
  assert.equal(data.items[0].playable_directly, true);
  assert.equal(network.mock.callCount(), 1);
});
