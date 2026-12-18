import { externalVideos, safeExternalUrl } from './external-video.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

function authorized(request, env) {
  const supplied = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  return Boolean(env.ADMIN_TOKEN && supplied && supplied === env.ADMIN_TOKEN);
}

function isDirectMedia(value) {
  try {
    const url = new URL(value);
    return ['.mp4', '.webm', '.ogv', '.m3u8'].some(ext => url.pathname.toLowerCase().endsWith(ext));
  } catch {
    return false;
  }
}

export async function catalogResponse(request, env) {
  if (!authorized(request, env)) return json({ error: 'unauthorized' }, 401);

  const url = new URL(request.url);
  const resolve = url.searchParams.get('resolve') === '1';
  const requestedLimit = Math.max(1, Number.parseInt(url.searchParams.get('limit') || (resolve ? '10' : '50'), 10) || 50);
  const limit = Math.min(resolve ? 10 : 100, requestedLimit);
  const offset = Math.max(0, Number.parseInt(url.searchParams.get('offset') || '0', 10) || 0);
  const [rows, count] = await Promise.all([
    env.DB.prepare(
      'SELECT id,title,source_type,object_key,external_url,content_type,size_bytes,created_at FROM videos WHERE moderation_status = \'approved\' ORDER BY created_at DESC LIMIT ? OFFSET ?'
    ).bind(limit, offset).all(),
    env.DB.prepare('SELECT COUNT(*) AS total FROM videos WHERE moderation_status = \'approved\'').first(),
  ]);

  const base = (env.PUBLIC_BASE_URL || url.origin).replace(/\/+$/, '');
  const items = await Promise.all((rows.results || []).map(async video => {
    const sourceUrl = safeExternalUrl(video.external_url);
    const stored = Boolean(video.object_key);
    const stream = sourceUrl && (resolve || isDirectMedia(sourceUrl))
      ? (await externalVideos(sourceUrl))[0] || null
      : null;
    const directUrl = stored
      ? base + '/media/' + encodeURIComponent(video.id)
      : (stream?.url || null);
    return {
      id: video.id,
      title: video.title,
      source_type: video.source_type,
      content_type: video.content_type || null,
      size_bytes: video.size_bytes ?? null,
      created_at: video.created_at,
      playback_url: base + '/watch/' + encodeURIComponent(video.id),
      direct_url: directUrl,
      stream_type: stored ? 'file' : stream ? (stream.hls ? 'hls' : 'file') : null,
      source_url: sourceUrl,
      playable_directly: Boolean(directUrl),
    };
  }));

  return json({
    ok: true,
    total: Number(count?.total || 0),
    limit,
    offset,
    resolve,
    items,
  });
}
