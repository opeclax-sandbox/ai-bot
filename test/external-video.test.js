import assert from 'node:assert/strict';
import { test } from 'node:test';
import { externalVideos, safeExternalUrl } from '../src/external-video.js';
import worker from '../src/index.js';

const source = 'https://51cg1.com/archives/123/';
const hls = 'https://media.example/clip.m3u8?token=a&part=1';
const htmlAttribute = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
const player = url => `<div data-config="${htmlAttribute(JSON.stringify({ video: { url } }))}"></div>`;
const watch = (url) => worker.fetch(new Request('https://preview.example/watch/clip'), {
  DB: { prepare() { return { bind() { return this; }, async first() { return { title: 'Clip', external_url: url, moderation_status: 'approved' }; } }; } },
});

test('recognizes direct video URLs and rejects unsafe schemes', async (t) => {
  const network = t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected fetch'); });
  assert.deepEqual(await externalVideos(hls), [{ url: hls, hls: true }]);
  assert.deepEqual(await externalVideos('https://media.example/clip.MP4?x=1'), [{ url: 'https://media.example/clip.MP4?x=1', hls: false }]);
  assert.deepEqual(await externalVideos('javascript:alert(1)'), []);
  assert.equal(safeExternalUrl('javascript:alert(1)'), null);
  assert.equal(safeExternalUrl('https://user:pass@example.com/file.mp4'), null);
  assert.equal(network.mock.callCount(), 0);
});

test('extracts and deduplicates supported article players, keeping the source link', async (t) => {
  const network = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, source);
    assert.equal(options.redirect, 'manual');
    return new Response(player(hls) + player(hls) + player('javascript:alert(1)') + player('https://media.example/other.mp4'));
  });
  const page = await (await watch(source)).text();
  assert.equal(network.mock.callCount(), 1);
  assert.match(page, /data-hls="https:\/\/media\.example\/clip\.m3u8\?token=a&amp;part=1"/);
  assert.equal((page.match(/data-hls=/g) || []).length, 1);
  assert.match(page, /src="https:\/\/media\.example\/other\.mp4"/);
  assert.match(page, /href="https:\/\/51cg1\.com\/archives\/123\/"/);
  assert.match(page, /src="\/vendor\/hls\.min\.js"/);
  assert.doesNotMatch(page, /javascript:alert/);
});

test('uses only explicitly allowed source hosts and paths', async (t) => {
  const network = t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected fetch'); });
  for (const url of [
    'https://51cg1.com.evil.example/archives/123/',
    'https://51cg1.com:444/archives/123/',
    'http://51cg1.com/archives/123/',
    'https://51cg1.com/',
    'https://hcclip-m4x9.web.zaka.live/#/xem/../../test',
  ]) assert.deepEqual(await externalVideos(url), [], url);
  assert.equal(network.mock.callCount(), 0);
});

test('resolves a specific HC.Clip catalog entry', async (t) => {
  const network = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://hcclip-m4x9.web.zaka.live/data/catalog.json');
    assert.equal(options.redirect, 'manual');
    return Response.json({ videos: [{ id: 'a1', url: hls }, { id: 'a2', url: 'https://media.example/other.mp4' }] });
  });
  assert.deepEqual(await externalVideos('https://hcclip-m4x9.web.zaka.live/#/xem/a1'), [{ url: hls, hls: true }]);
  assert.equal(network.mock.callCount(), 1);
});

test('keeps the source link when a source redirects, fails, or exceeds the limit', async (t) => {
  for (const response of [
    () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } }),
    () => new Response(null, { status: 503 }),
    () => new Response('large', { headers: { 'content-length': String(2 * 1024 * 1024 + 1) } }),
    () => new Response(new Uint8Array(2 * 1024 * 1024 + 1)),
    () => { throw new Error('unavailable'); },
  ]) {
    const network = t.mock.method(globalThis, 'fetch', response);
    const page = await (await watch(source)).text();
    assert.match(page, /href="https:\/\/51cg1\.com\/archives\/123\/"/);
    assert.doesNotMatch(page, /<video\b/);
    assert.equal(network.mock.callCount(), 1);
    network.mock.restore();
  }
});
