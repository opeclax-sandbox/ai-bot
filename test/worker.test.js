import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DomUtils, parseDocument } from 'htmlparser2';
import worker from '../src/index.js';

const origin = 'https://preview.example';
const bot = 'https://api.telegram.org/botfake-token';
const downloadUrl = 'https://api.telegram.org/file/botfake-token/clips/file';
const telegramOk = () => Response.json({ ok: true, result: {} });

function request(path, env = {}, options) {
  return worker.fetch(new Request(new URL(path, origin), options), env);
}

async function expectJson(response, status, body) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type'), /^application\/json\b/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), body);
}

function database({ first = null, rows = {}, events = [] } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      const table = sql.match(/\b(?:FROM|INTO)\s+(\w+)/i)?.[1];
      let args = [];
      const record = (operation) => {
        calls.push({ operation, table, args });
        events.push(operation + ':' + table);
      };
      return {
        bind(...values) {
          args = values;
          return this;
        },
        async first() {
          record('first');
          return first;
        },
        async all() {
          record('all');
          return rows[table] ?? {};
        },
        async run() {
          record('run');
          return { success: true };
        },
      };
    },
  };
}

function webhook(update, env, headers) {
  return request('/api/telegram/webhook', env, {
    method: 'POST',
    headers,
    body: JSON.stringify(update),
  });
}

function message(fields) {
  return { message: { chat: { id: 7 }, from: { id: 42, first_name: 'Mai' }, ...fields } };
}

function mockNetwork(t, routes = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({
      url,
      method: options?.method ?? 'GET',
      body: options?.body && JSON.parse(options.body),
    });
    if (!Object.hasOwn(routes, url)) throw new Error('Unexpected network request: ' + url);
    return routes[url]();
  });
  return calls;
}

function sent(chatId, text) {
  return { url: bot + '/sendMessage', method: 'POST', body: { chat_id: chatId, text } };
}

test('health reports the environment and defaults to unknown', async () => {
  for (const [env, environment] of [[{ APP_ENV: 'preview' }, 'preview'], [{}, 'unknown']]) {
    await expectJson(await request('/api/health', env), 200, { ok: true, service: 'ai-bot', environment });
  }
});

test('public preview reports the catalog, provider, and environment status', async () => {
  const publicPage = await request('/?source=preview');
  assert.equal(publicPage.status, 200);
  assert.match(publicPage.headers.get('content-type'), /^text\/html\b/);
  assert.equal(publicPage.headers.get('x-content-type-options'), 'nosniff');
  const landing = await publicPage.text();
  assert.match(landing, /HGXXX Preview/);

  const document = parseDocument(landing);
  const notice = DomUtils.findOne((node) => node.attribs.role === 'status', document.children);
  assert.ok(notice, 'expected an accessible catalog notice');
  const noticeText = DomUtils.textContent(notice);
  assert.match(noticeText, /Danh mục chưa được công khai/);
  assert.match(noticeText, /560 mục đang chờ xác minh quyền phân phối, độ tuổi và sự đồng thuận/);

  const status = DomUtils.findOne(
    (node) => node.attribs['aria-label'] === 'Trạng thái hệ thống', document.children,
  );
  assert.ok(status, 'expected a labeled system status section');
  const panels = DomUtils.getElementsByTagName('article', status.children).map(DomUtils.textContent);
  assert.ok(panels.some((panel) => /Danh mục thực\s*560\s*Chưa công khai/.test(panel)));
  assert.ok(panels.some((panel) => /Provider\s*3\s*\/\s*3\s*Đang khóa/.test(panel)));
  assert.ok(panels.some((panel) => /Môi trường\s*Preview\s*Production chưa thay đổi/.test(panel)));
});

test('public preview cards are labeled as demos and expose no playback or admin controls', async () => {
  const document = parseDocument(await (await request('/')).text());
  const catalog = DomUtils.getElementsByTagName('section', document.children).find((section) =>
    DomUtils.getElementsByTagName('h2', section.children).some((heading) =>
      DomUtils.textContent(heading).includes('Danh mục mẫu an toàn')),
  );
  assert.ok(catalog, 'expected a sample catalog section');
  const cards = DomUtils.getElementsByTagName('article', catalog.children);
  assert.ok(cards.length > 1, 'expected multiple sample cards');
  for (const card of cards) {
    assert.match(DomUtils.textContent(card), /MẪU\s*·\s*KHÔNG PHÁT/);
    assert.match(DomUtils.textContent(card), /không có tệp media/);
  }

  for (const tag of ['video', 'audio', 'source', 'iframe', 'embed', 'object', 'script', 'form', 'input', 'button']) {
    assert.equal(DomUtils.getElementsByTagName(tag, document.children).length, 0, `unexpected <${tag}>`);
  }
  const action = DomUtils.findOne(
    (node) => Object.keys(node.attribs).some((attribute) => attribute.startsWith('on')) ||
      (node.name === 'a' && node.attribs.href != null && !node.attribs.href.startsWith('#')),
    document.children,
  );
  assert.equal(action, null, 'preview should not run inline handlers or link to another page');
});

test('public preview renders without fetching live catalog data or static assets', async (t) => {
  const networkCalls = mockNetwork(t);
  const DB = database();
  const VIDEOS = { get: t.mock.fn() };
  const ASSETS = { fetch: t.mock.fn() };

  const response = await request('/', { DB, VIDEOS, ASSETS, APP_ENV: 'production' });
  assert.equal(response.status, 200);
  assert.match(await response.text(), /PREVIEW · KHÔNG PHẢI PRODUCTION/);
  assert.deepEqual(DB.calls, []);
  assert.equal(VIDEOS.get.mock.callCount(), 0);
  assert.equal(ASSETS.fetch.mock.callCount(), 0);
  assert.deepEqual(networkCalls, []);
});

test('GET /admin serves the admin dashboard even with a query string', async () => {
  const adminPage = await request('/admin?source=bookmark');
  assert.equal(adminPage.status, 200);
  assert.match(adminPage.headers.get('content-type'), /^text\/html\b/);
  const dashboard = await adminPage.text();
  assert.match(dashboard, /AI BOT \/ CONTROL/);
  assert.match(dashboard, /id="token" type="password"/);
  assert.match(dashboard, /Nhật ký Telegram/);
});

test('requests for static assets reach the asset binding', async () => {
  const incoming = new Request(origin + '/assets/icon.svg?v=1');
  const outgoing = new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } });
  const ASSETS = { fetch: (forwarded) => {
    assert.equal(forwarded, incoming);
    return outgoing;
  } };
  assert.equal(await worker.fetch(incoming, { ASSETS }), outgoing);
});

test('GET paths that only resemble /admin reach the asset binding unchanged', async (t) => {
  for (const path of ['/admin/', '/admin.css', '/Admin']) {
    await t.test(path, async (route) => {
      const incoming = new Request(new URL(path, origin));
      const outgoing = new Response('asset binding response', { status: 404 });
      const ASSETS = { fetch: route.mock.fn(() => outgoing) };

      assert.equal(await worker.fetch(incoming, { ASSETS }), outgoing);
      assert.equal(ASSETS.fetch.mock.callCount(), 1);
      assert.equal(ASSETS.fetch.mock.calls[0].arguments[0], incoming);
    });
  }
});

test('non-GET requests to the public and admin pages reach the asset binding unchanged', async (t) => {
  for (const path of ['/', '/admin']) {
    for (const method of ['HEAD', 'POST', 'OPTIONS']) {
      await t.test(`${method} ${path}`, async (route) => {
        const incoming = new Request(`${origin}${path}?source=test`, {
          method,
          body: method === 'POST' ? 'asset request' : undefined,
        });
        const outgoing = new Response(null, { status: 405 });
        const ASSETS = { fetch: route.mock.fn(() => outgoing) };

        assert.equal(await worker.fetch(incoming, { ASSETS }), outgoing);
        assert.equal(ASSETS.fetch.mock.callCount(), 1);
        assert.equal(ASSETS.fetch.mock.calls[0].arguments[0], incoming);
      });
    }
  }
});

test('admin reads and deletes require a configured token before accessing storage', async () => {
  const DB = database();
  for (const [path, method] of [
    ['/api/admin/overview', 'GET'],
    ['/api/admin/videos/example', 'DELETE'],
  ]) {
    for (const [env, headers] of [
      [{ ADMIN_TOKEN: 'admin' }, {}],
      [{ ADMIN_TOKEN: 'admin' }, { authorization: 'Bearer wrong' }],
      [{}, { authorization: 'Bearer admin' }],
    ]) {
      await expectJson(await request(path, { ...env, DB }, { method, headers }), 401, { error: 'unauthorized' });
    }
  }
  assert.deepEqual(DB.calls, []);
});

test('admin overview returns rows and reports bot configuration', async () => {
  const videos = [{ id: 'v1', title: 'Clip', source_type: 'url' }];
  const logs = [{ user_name: 'Mai', content: 'Hello', reply: 'Hi' }];
  const DB = database({ rows: { videos: { results: videos }, logs: { results: logs } } });
  const env = { ADMIN_TOKEN: 'admin', BOT_TOKEN: 'fake-token', DB };
  await expectJson(await request('/api/admin/overview', env, {
    headers: { authorization: 'bearer admin' },
  }), 200, { videos, logs, botConfigured: true });

  await expectJson(await request('/api/admin/overview?token=admin', {
    ADMIN_TOKEN: 'admin',
    DB: database(),
  }), 200, { videos: [], logs: [], botConfigured: false });
});

test('admin delete removes the stored object before the row and decodes the video ID', async () => {
  const events = [];
  const DB = database({ first: { object_key: 'videos/object' }, events });
  const env = { ADMIN_TOKEN: 'admin', DB, VIDEOS: { delete: async (key) => events.push(key) } };

  await expectJson(await request('/api/admin/videos/a%2Fb', env, {
    method: 'DELETE',
    headers: { authorization: 'Bearer admin' },
  }), 200, { ok: true });

  assert.deepEqual(events, ['first:videos', 'videos/object', 'run:videos']);
  assert.deepEqual(DB.calls.map(({ args }) => args), [['a/b'], ['a/b']]);
});

test('admin delete handles external links and missing rows without accessing R2', async () => {
  for (const [row, status, body, operations] of [
    [{ object_key: null }, 200, { ok: true }, ['first', 'run']],
    [null, 404, { error: 'not_found' }, ['first']],
  ]) {
    const DB = database({ first: row });
    await expectJson(await request('/api/admin/videos/link', { ADMIN_TOKEN: 'admin', DB }, {
      method: 'DELETE',
      headers: { authorization: 'Bearer admin' },
    }), status, body);
    assert.deepEqual(DB.calls.map(({ operation }) => operation), operations);
  }
});

test('admin delete preserves the database row if R2 deletion fails', async () => {
  const DB = database({ first: { object_key: 'videos/key' } });
  const unavailable = new Error('R2 unavailable');

  await assert.rejects(request('/api/admin/videos/clip', {
    ADMIN_TOKEN: 'admin',
    DB,
    VIDEOS: { async delete() { throw unavailable; } },
  }, {
    method: 'DELETE',
    headers: { authorization: 'Bearer admin' },
  }), (error) => error === unavailable);

  assert.deepEqual(DB.calls, [{ operation: 'first', table: 'videos', args: ['clip'] }]);
});

test('watch pages render stored videos and escape external titles and links', async () => {
  const stored = database({ first: { title: 'Stored clip', object_key: 'videos/stored' } });
  const player = await request('/watch/a%2Fb', { DB: stored });
  assert.equal(player.status, 200);
  assert.equal(player.headers.get('x-content-type-options'), 'nosniff');
  assert.match(await player.text(), /<video\b[^>]*src="\/media\/a%2Fb"/);
  assert.deepEqual(stored.calls[0].args, ['a/b']);

  const external = database({ first: {
    title: `Mai's "A & B" <clip>`,
    external_url: 'https://video.example/watch?v=1&lang=vi',
  } });
  const link = await request('/watch/external', { DB: external });
  assert.equal(link.status, 200);
  const page = await link.text();
  assert.ok(page.includes('<h1>Mai&#39;s &quot;A &amp; B&quot; &lt;clip&gt;</h1>'));
  assert.ok(page.includes('href="https://video.example/watch?v=1&amp;lang=vi" rel="noopener noreferrer"'));
  assert.doesNotMatch(page, /<video\b/);

  assert.equal((await request('/watch/missing', { DB: database() })).status, 404);
});

test('media streams R2 bytes with the saved MIME type or the default', async () => {
  const contents = new Uint8Array([0, 1, 128, 255]);
  for (const [contentType, expected] of [['video/webm', 'video/webm'], [null, 'video/mp4']]) {
    const DB = database({ first: { object_key: 'videos/key', content_type: contentType } });
    const VIDEOS = { async get(key) {
      assert.equal(key, 'videos/key');
      return { body: new Response(contents).body };
    } };
    const response = await request('/media/a%20b', { DB, VIDEOS });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), expected);
    assert.equal(response.headers.get('cache-control'), 'public, max-age=3600');
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), contents);
    assert.deepEqual(DB.calls[0].args, ['a b']);
  }
});

test('media supports byte ranges and seeking with accurate response headers', async () => {
  const contents = new Uint8Array([0, 1, 2, 3, 4, 5]);
  const meta = { size: contents.length, etag: 'etag', httpEtag: '"etag"', uploaded: new Date('2026-01-01T00:00:00Z') };
  const calls = [];
  const env = {
    DB: database({ first: { object_key: 'videos/key', content_type: 'video/mp4' } }),
    VIDEOS: {
      async head() { return meta; },
      async get(key, options) {
        calls.push(options);
        const range = options?.range;
        return { ...meta, body: new Response(range ? contents.slice(range.offset, range.offset + range.length) : contents).body };
      },
    },
  };
  for (const [header, status, expected, contentRange] of [
    ['bytes=1-3', 206, [1, 2, 3], 'bytes 1-3/6'],
    ['bytes=4-', 206, [4, 5], 'bytes 4-5/6'],
    ['bytes=-2', 206, [4, 5], 'bytes 4-5/6'],
    ['bytes=-999999999999999999999999', 206, [0, 1, 2, 3, 4, 5], 'bytes 0-5/6'],
    ['bytes=0-999', 206, [0, 1, 2, 3, 4, 5], 'bytes 0-5/6'],
    ['bytes=6-', 416, [], 'bytes */6'],
    ['bytes=-0', 416, [], 'bytes */6'],
    ['bytes=3-1', 200, [0, 1, 2, 3, 4, 5], null],
    ['bytes=0-1,3-4', 200, [0, 1, 2, 3, 4, 5], null],
    ['items=0-1', 200, [0, 1, 2, 3, 4, 5], null],
  ]) {
    const response = await request('/media/clip', env, { headers: { range: header } });
    assert.equal(response.status, status, header);
    assert.equal(response.headers.get('content-range'), contentRange, header);
    assert.equal(response.headers.get('accept-ranges'), 'bytes', header);
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], expected, header);
    if (status !== 416) assert.equal(response.headers.get('content-length'), String(expected.length), header);
  }
  assert.deepEqual(calls[0], { range: { offset: 1, length: 3 }, onlyIf: { etagMatches: 'etag' } });
  const head = await request('/media/clip', env, { method: 'HEAD', headers: { range: 'bytes=1-3' } });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), '6');
  assert.equal(head.headers.get('etag'), '"etag"');
  assert.equal(await head.text(), '');
});

test('media honors If-Range and avoids mixing bytes after an object replacement', async () => {
  const meta = { size: 4, etag: 'old', httpEtag: '"old"', uploaded: new Date('2026-01-01T00:00:00Z') };
  let changed = false;
  const calls = [];
  const env = {
    DB: database({ first: { object_key: 'videos/key' } }),
    VIDEOS: {
      async head() { return meta; },
      async get(key, options) {
        calls.push(options);
        if (changed && options) return { ...meta, etag: 'new' };
        return { ...meta, body: new Response(options ? 'bc' : 'abcd').body };
      },
    },
  };
  for (const [ifRange, status] of [['"old"', 206], ['Thu, 01 Jan 2026 00:00:00 GMT', 206], ['"other"', 200], ['W/"old"', 200], ['Wed, 31 Dec 2025 23:59:59 GMT', 200]]) {
    const response = await request('/media/clip', env, { headers: { range: 'bytes=1-2', 'if-range': ifRange } });
    assert.equal(response.status, status, ifRange);
    assert.equal(await response.text(), status === 206 ? 'bc' : 'abcd');
  }
  changed = true;
  const response = await request('/media/clip', env, { headers: { range: 'bytes=1-2' } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-range'), null);
  assert.equal(await response.text(), 'abcd');
  assert.equal(calls.at(-1), undefined);
});

test('media returns 404 for a missing row, an external link, and a missing object', async () => {
  for (const row of [null, { object_key: null }, { object_key: 'videos/missing' }]) {
    const lookups = [];
    const response = await request('/media/missing', {
      DB: database({ first: row }),
      VIDEOS: { async get(key) { lookups.push(key); return null; } },
    });
    assert.equal(response.status, 404);
    assert.deepEqual(lookups, row?.object_key ? ['videos/missing'] : []);
  }
});

test('webhook enforces the configured secret before parsing and acknowledges irrelevant updates', async (t) => {
  const calls = mockNetwork(t);
  const DB = database();
  const env = { DB, TELEGRAM_WEBHOOK_SECRET: 'secret' };
  const invalid = (headers) => request('/api/telegram/webhook', env, {
    method: 'POST',
    headers,
    body: '{',
  });

  await expectJson(await invalid(), 401, { error: 'unauthorized' });
  await expectJson(await invalid({ 'x-telegram-bot-api-secret-token': 'wrong' }), 401, { error: 'unauthorized' });
  const headers = { 'x-telegram-bot-api-secret-token': 'secret' };
  await expectJson(await invalid(headers), 500, { error: 'webhook_failed' });
  await expectJson(await webhook({ callback_query: {} }, env, headers), 200, { ok: true });
  await expectJson(await webhook(message({ photo: [] }), { DB }), 200, { ok: true });
  assert.deepEqual(calls, []);
  assert.deepEqual(DB.calls, []);
});

test('webhook answers /start without requesting Gemini and logs the reply', async (t) => {
  const calls = mockNetwork(t, { [bot + '/sendMessage']: telegramOk });
  const DB = database();
  const command = '/start';
  const response = await webhook(message({ text: command }), { DB, BOT_TOKEN: 'fake-token', GEMINI_API_KEY: 'unused' });
  await expectJson(response, 200, { ok: true });
  const reply = 'AI Bot đã sẵn sàng. Gửi câu hỏi, URL hoặc video (tối đa 20 MB).';
  assert.deepEqual(calls, [sent(7, reply)]);
  assert.deepEqual(DB.calls, [{ operation: 'run', table: 'logs', args: ['42', 'Mai', command, reply] }]);
});

test('webhook saves the first URL and replies with a watch link to the saved ID', async (t) => {
  const calls = mockNetwork(t, { [bot + '/sendMessage']: telegramOk });
  const DB = database();
  const text = 'Watch https://video.example/clip or http://video.example/other';
  const response = await webhook(message({ text }), { DB, BOT_TOKEN: 'fake-token', PUBLIC_BASE_URL: origin });
  await expectJson(response, 200, { ok: true });
  const [video] = DB.calls;
  const [id] = video.args;
  assert.match(id, /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i);
  const reply = 'Đã lưu liên kết. Trang xem: ' + origin + '/watch/' + id;
  assert.deepEqual(calls, [sent(7, reply)]);
  assert.deepEqual(DB.calls, [
    { operation: 'run', table: 'videos', args: [id, 'Link từ Mai', 'url', 'https://video.example/clip'] },
    { operation: 'run', table: 'logs', args: ['42', 'Mai', text, reply] },
  ]);
});

test('webhook saves a URL from a caption and uses the webhook origin without a public base URL', async (t) => {
  const calls = mockNetwork(t, { [bot + '/sendMessage']: telegramOk });
  const DB = database();
  const url = 'http://video.example/clip';
  const caption = 'Watch ' + url;

  await expectJson(await webhook(message({ caption, from: undefined }), {
    DB, BOT_TOKEN: 'fake-token',
  }), 200, { ok: true });

  const [id] = DB.calls[0].args;
  const reply = 'Đã lưu liên kết. Trang xem: ' + origin + '/watch/' + id;
  assert.deepEqual(calls, [sent(7, reply)]);
  assert.deepEqual(DB.calls, [
    { operation: 'run', table: 'videos', args: [id, 'Link từ Telegram', 'url', url] },
    { operation: 'run', table: 'logs', args: ['', 'Telegram user', caption, reply] },
  ]);
});


test('webhook returns a direct playback URL for a video link and trims trailing punctuation', async (t) => {
  const calls = mockNetwork(t, { [bot + '/sendMessage']: telegramOk });
  const DB = database();
  const text = 'Play https://cdn.example/clip.mp4).';
  await expectJson(await webhook(message({ text }), {
    DB, BOT_TOKEN: 'fake-token', PUBLIC_BASE_URL: origin,
  }), 200, { ok: true });
  const [video] = DB.calls;
  const [id] = video.args;
  const reply = 'Đã lưu liên kết. Trang xem: ' + origin + '/watch/' + id
    + '\nURL phát: https://cdn.example/clip.mp4';
  assert.deepEqual(calls, [sent(7, reply)]);
  assert.deepEqual(DB.calls, [
    { operation: 'run', table: 'videos', args: [id, 'Link từ Mai', 'url', 'https://cdn.example/clip.mp4'] },
    { operation: 'run', table: 'logs', args: ['42', 'Mai', text, reply] },
  ]);
});

test('webhook preserves punctuation inside Telegram URL entities in text and captions', async (t) => {
  mockNetwork(t, { [bot + '/sendMessage']: telegramOk });
  const prefix = '🎬 Play (';
  const url = 'https://cdn.example/clip.mp4?token=abc)!';
  const content = prefix + url + ').';
  const entities = [{ type: 'url', offset: prefix.length, length: url.length }];

  for (const fields of [{ text: content, entities }, { caption: content, caption_entities: entities }]) {
    const DB = database();
    await expectJson(await webhook(message(fields), {
      DB, BOT_TOKEN: 'fake-token', PUBLIC_BASE_URL: origin,
    }), 200, { ok: true });
    assert.equal(DB.calls[0].args[3], url);
  }
});

test('webhook resolves supported article pages and replies with the extracted HLS stream', async (t) => {
  const source = 'https://51cg1.com/archives/123/';
  const stream = 'https://media.example/clip.m3u8?token=abc';
  const config = JSON.stringify({ video: { url: stream } })
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;');
  const calls = mockNetwork(t, {
    [source]: () => new Response('<div data-config="' + config + '"></div>'),
    [bot + '/sendMessage']: telegramOk,
  });
  const DB = database();
  const text = 'Video: ' + source;
  await expectJson(await webhook(message({ text }), {
    DB, BOT_TOKEN: 'fake-token', PUBLIC_BASE_URL: origin,
  }), 200, { ok: true });
  const [id] = DB.calls[0].args;
  const reply = 'Đã lưu liên kết. Trang xem: ' + origin + '/watch/' + id
    + '\nURL phát: ' + stream;
  assert.deepEqual(calls, [
    { url: source, method: 'GET', body: undefined },
    sent(7, reply),
  ]);
  assert.deepEqual(DB.calls, [
    { operation: 'run', table: 'videos', args: [id, 'Link từ Mai', 'url', source] },
    { operation: 'run', table: 'logs', args: ['42', 'Mai', text, reply] },
  ]);
});

test('webhook rejects URLs containing embedded credentials without saving them', async (t) => {
  const calls = mockNetwork(t, { [bot + '/sendMessage']: telegramOk });
  const DB = database();
  const text = 'https://user:password@cdn.example/clip.mp4';
  const reply = 'URL không hợp lệ. Hãy gửi liên kết HTTP hoặc HTTPS không chứa thông tin đăng nhập.';
  await expectJson(await webhook(message({ text }), { DB, BOT_TOKEN: 'fake-token' }), 200, { ok: true });
  assert.deepEqual(calls, [sent(7, reply)]);
  assert.deepEqual(DB.calls, [
    { operation: 'run', table: 'logs', args: ['42', 'Mai', text, reply] },
  ]);
});

const gemini = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=fake%2Bkey';

test('webhook sends Gemini the full prompt, joins reply parts, and bounds stored logs', async (t) => {
  const prompt = 'x'.repeat(4001);
  const part = 'y'.repeat(4000);
  const calls = mockNetwork(t, {
    [gemini]: () => Response.json({ candidates: [{ content: { parts: [{ text: part }, {}, { text: '!' }] } }] }),
    [bot + '/sendMessage']: telegramOk,
  });
  const DB = database();
  await expectJson(await webhook(message({ text: prompt, from: undefined }), {
    DB, BOT_TOKEN: 'fake-token', GEMINI_API_KEY: 'fake+key',
  }), 200, { ok: true });
  assert.deepEqual(calls, [
    { url: gemini, method: 'POST', body: { contents: [{ parts: [{ text: prompt }] }] } },
    sent(7, part + '!'),
  ]);
  assert.deepEqual(DB.calls, [
    { operation: 'run', table: 'logs', args: ['', 'Telegram user', prompt.slice(0, 4000), part] },
  ]);
});

for (const [name, key, reply] of [
  ['Gemini is unconfigured', undefined, 'AI chưa được cấu hình.'],
  ['Gemini has no candidates', 'fake+key', 'Không có phản hồi.'],
]) {
  test('webhook sends a fallback when ' + name, async (t) => {
    const calls = mockNetwork(t, {
      [gemini]: () => Response.json({ candidates: [] }),
      [bot + '/sendMessage']: telegramOk,
    });
    const DB = database();
    await expectJson(await webhook(message({ text: 'Question' }), {
      DB, BOT_TOKEN: 'fake-token', GEMINI_API_KEY: key,
    }), 200, { ok: true });
    assert.deepEqual(calls.map(({ url }) => url), key ? [gemini, bot + '/sendMessage'] : [bot + '/sendMessage']);
    assert.deepEqual(calls.at(-1), sent(7, reply));
    assert.deepEqual(DB.calls[0].args, ['42', 'Mai', 'Question', reply]);
  });
}

for (const [name, failingUrl] of [['Gemini', gemini], ['Telegram sendMessage', bot + '/sendMessage']]) {
  test(name + ' failure returns the webhook error without recording a delivered reply', async (t) => {
    const calls = mockNetwork(t, {
      [gemini]: () => new Response(null, { status: 503 }),
      [bot + '/sendMessage']: () => Response.json({ ok: false, description: 'Unavailable' }),
    });
    const DB = database();
    await expectJson(await webhook(message({ text: 'Question' }), {
      DB, BOT_TOKEN: 'fake-token', GEMINI_API_KEY: failingUrl === gemini ? 'fake+key' : undefined,
    }), 500, { error: 'webhook_failed' });
    assert.deepEqual(calls.map(({ url }) => url), [failingUrl]);
    assert.deepEqual(DB.calls, []);
  });
}

const getFile = { url: bot + '/getFile', method: 'POST', body: { file_id: 'telegram-file' } };
const download = { url: downloadUrl, method: 'GET', body: undefined };
const videoUpdate = message({ video: { file_id: 'telegram-file' } });
const fileInfo = () => Response.json({ ok: true, result: { file_path: 'clips/file' } });

test('webhook accepts a video exactly at the byte limit and stores matching metadata', async (t) => {
  const contents = new Uint8Array([0, 128, 255]);
  const calls = mockNetwork(t, {
    [getFile.url]: fileInfo,
    [downloadUrl]: () => new Response(contents),
    [bot + '/sendMessage']: telegramOk,
  });
  const writes = [];
  const DB = database();
  const response = await webhook(videoUpdate, {
    DB, BOT_TOKEN: 'fake-token', MAX_UPLOAD_BYTES: '3', PUBLIC_BASE_URL: origin,
    VIDEOS: { async put(key, body, options) { writes.push({ key, body: new Uint8Array(body), options }); } },
  });
  await expectJson(response, 200, { ok: true });
  const [id] = DB.calls[0].args;
  const key = 'videos/' + id;
  const reply = 'Đã lưu video: ' + origin + '/watch/' + id;
  assert.deepEqual(calls, [getFile, download, sent(7, reply)]);
  assert.deepEqual(writes, [{ key, body: contents, options: { httpMetadata: { contentType: 'video/mp4' } } }]);
  assert.deepEqual(DB.calls, [
    { operation: 'run', table: 'videos', args: [id, 'Video từ Mai', 'telegram', key, 'telegram-file', 'video/mp4', 3] },
    { operation: 'run', table: 'logs', args: ['42', 'Mai', '', reply] },
  ]);
});

for (const [name, fileResponse] of [
  ['download fails', () => new Response(null, { status: 502 })],
  ['download is one byte over the limit', () => new Response(new Uint8Array(4))],
]) {
  test('webhook does not store a video or reply when the ' + name, async (t) => {
    const calls = mockNetwork(t, { [getFile.url]: fileInfo, [downloadUrl]: fileResponse });
    const put = t.mock.fn();
    const DB = database();
    await expectJson(await webhook(videoUpdate, {
      DB, BOT_TOKEN: 'fake-token', MAX_UPLOAD_BYTES: '3', VIDEOS: { put },
    }), 500, { error: 'webhook_failed' });
    assert.deepEqual(calls, [getFile, download]);
    assert.equal(put.mock.callCount(), 0);
    assert.deepEqual(DB.calls, []);
  });
}

test('webhook keeps a video caption as its title and stores the supplied MIME type', async (t) => {
  const calls = mockNetwork(t, {
    [getFile.url]: fileInfo,
    [downloadUrl]: () => new Response(new Uint8Array([42])),
    [bot + '/sendMessage']: telegramOk,
  });
  const DB = database();
  const put = t.mock.fn();
  const caption = 'Source: https://video.example/clip';
  const video = { file_id: 'telegram-file', mime_type: 'video/webm' };

  await expectJson(await webhook(message({ caption, video }), {
    DB, BOT_TOKEN: 'fake-token', VIDEOS: { put },
  }), 200, { ok: true });

  const [id] = DB.calls[0].args;
  const key = 'videos/' + id;
  const reply = 'Đã lưu video: ' + origin + '/watch/' + id;
  assert.deepEqual(calls, [getFile, download, sent(7, reply)]);
  assert.deepEqual(put.mock.calls.map(({ arguments: [objectKey, body, options] }) => [
    objectKey, new Uint8Array(body), options,
  ]), [[key, new Uint8Array([42]), { httpMetadata: { contentType: 'video/webm' } }]]);
  assert.deepEqual(DB.calls, [
    { operation: 'run', table: 'videos', args: [id, caption, 'telegram', key, video.file_id, 'video/webm', 1] },
    { operation: 'run', table: 'logs', args: ['42', 'Mai', caption, reply] },
  ]);
});

test('webhook uses the configured public base URL for video links and removes trailing slashes', async (t) => {
  const calls = mockNetwork(t, {
    [getFile.url]: fileInfo,
    [downloadUrl]: () => new Response(new Uint8Array([42])),
    [bot + '/sendMessage']: telegramOk,
  });
  const DB = database();
  await expectJson(await webhook(videoUpdate, {
    DB, BOT_TOKEN: 'fake-token', PUBLIC_BASE_URL: 'https://watch.example/base/',
    VIDEOS: { async put() {} },
  }), 200, { ok: true });
  const [id] = DB.calls[0].args;
  assert.deepEqual(calls.at(-1), sent(7, 'Đã lưu video: https://watch.example/base/watch/' + id));
});

for (const [name, botToken, routes, failPut, expectedCalls] of [
  ['the bot token is missing', undefined, {}, false, []],
  ['Telegram cannot resolve the file', 'fake-token', {
    [getFile.url]: () => Response.json({ ok: false, description: 'File not found' }),
  }, false, [getFile]],
  ['R2 rejects the upload', 'fake-token', {
    [getFile.url]: fileInfo,
    [downloadUrl]: () => new Response(new Uint8Array([42])),
  }, true, [getFile, download]],
]) {
  test('webhook does not save metadata or send a reply when ' + name, async (t) => {
    const calls = mockNetwork(t, routes);
    const DB = database();
    const put = t.mock.fn(async () => { throw new Error('R2 unavailable'); });

    await expectJson(await webhook(videoUpdate, {
      DB, BOT_TOKEN: botToken, VIDEOS: { put },
    }), 500, { error: 'webhook_failed' });

    assert.deepEqual(calls, expectedCalls);
    assert.equal(put.mock.callCount(), failPut ? 1 : 0);
    assert.deepEqual(DB.calls, []);
  });
}

test('webhook falls back to the first visible URL when Telegram entity metadata is unusable', async (t) => {
  const calls = mockNetwork(t, { [bot + '/sendMessage']: telegramOk });
  const url = 'https://cdn.example/clip.mp4';
  const prefix = 'Play (';
  const text = prefix + url + ')! then https://cdn.example/other.mp4';
  const valid = { type: 'url', offset: prefix.length, length: url.length };
  const second = 'https://cdn.example/other.mp4';

  for (const [label, entities] of [
    ['missing array', valid],
    ['null entity', [null]],
    ['wrong type', [{ ...valid, type: 'text_link', url: second }]],
    ['later URL', [{ type: 'url', offset: text.indexOf(second), length: second.length }]],
    ['shifted offset', [{ ...valid, offset: valid.offset + 1 }]],
    ['fractional length', [{ ...valid, length: valid.length - 0.5 }]],
    ['zero length', [{ ...valid, length: 0 }]],
    ['past end of text', [{ ...valid, length: text.length }]],
  ]) {
    const DB = database();
    await expectJson(await webhook(message({ text, entities }), {
      DB, BOT_TOKEN: 'fake-token',
    }), 200, { ok: true });

    const [video] = DB.calls;
    const [id] = video.args;
    const reply = 'Đã lưu liên kết. Trang xem: ' + origin + '/watch/' + id + '\nURL phát: ' + url;
    assert.deepEqual(DB.calls, [
      { operation: 'run', table: 'videos', args: [id, 'Link từ Mai', 'url', url] },
      { operation: 'run', table: 'logs', args: ['42', 'Mai', text, reply] },
    ], label);
    assert.deepEqual(calls.at(-1), sent(7, reply), label);
  }

  assert.equal(calls.length, 8);
});

test('webhook saves the article and replies with its watch link when upstream is unavailable', async (t) => {
  const source = 'https://51cg1.com/archives/123/';
  const calls = mockNetwork(t, {
    [source]: () => new Response(null, { status: 503 }),
    [bot + '/sendMessage']: telegramOk,
  });
  const DB = database();
  const caption = 'Video: <HTTPS://51cg1.com/archives/123/>';
  await expectJson(await webhook(message({ caption }), {
    DB, BOT_TOKEN: 'fake-token', PUBLIC_BASE_URL: 'https://watch.example///',
  }), 200, { ok: true });

  const [id] = DB.calls[0].args;
  const reply = 'Đã lưu liên kết. Trang xem: https://watch.example/watch/' + id;
  assert.deepEqual(calls, [
    { url: source, method: 'GET', body: undefined },
    sent(7, reply),
  ]);
  assert.deepEqual(DB.calls, [
    { operation: 'run', table: 'videos', args: [id, 'Link từ Mai', 'url', source] },
    { operation: 'run', table: 'logs', args: ['42', 'Mai', caption, reply] },
  ]);
});
