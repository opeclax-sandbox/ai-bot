const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

function authorized(request, env) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\\s+/i, '');
  return Boolean(env.ADMIN_TOKEN && token && token === env.ADMIN_TOKEN);
}

export async function moderationResponse(request, env) {
  if (!authorized(request, env)) return json({ error: 'unauthorized' }, 401);
  const url = new URL(request.url);
  const status = url.searchParams.get('status') || 'pending';
  if (!['pending', 'approved', 'rejected', 'all'].includes(status)) {
    return json({ error: 'invalid_status' }, 400);
  }

  if (request.method === 'GET') {
    const limit = Math.min(100, Math.max(1, Number.parseInt(url.searchParams.get('limit') || '50', 10) || 50));
    const offset = Math.max(0, Number.parseInt(url.searchParams.get('offset') || '0', 10) || 0);
    const where = status === 'all' ? '' : ' WHERE moderation_status = ?';
    const statement = env.DB.prepare(
      'SELECT id,title,source_type,external_url,content_type,size_bytes,created_at,moderation_status FROM videos' +
      where + ' ORDER BY created_at DESC LIMIT ? OFFSET ?'
    );
    const rows = status === 'all'
      ? await statement.bind(limit, offset).all()
      : await statement.bind(status, limit, offset).all();
    const countStatement = env.DB.prepare('SELECT COUNT(*) AS total FROM videos' + where);
    const count = status === 'all'
      ? await countStatement.first()
      : await countStatement.bind(status).first();
    return json({ ok: true, status, total: Number(count?.total || 0), limit, offset, items: rows.results || [] });
  }

  if (request.method === 'PATCH') {
    const match = /^\\/api\\/admin\\/videos\\/([^/]+)\\/status$/.exec(url.pathname);
    if (!match) return json({ error: 'not_found' }, 404);
    let body;
    try { body = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }
    if (!body || !['approved', 'rejected'].includes(body.status)) {
      return json({ error: 'invalid_status' }, 400);
    }
    let videoId;
    try { videoId = decodeURIComponent(match[1]); } catch { return json({ error: 'invalid_id' }, 400); }
    const result = await env.DB.prepare(
      'UPDATE videos SET moderation_status = ? WHERE id = ?'
    ).bind(body.status, videoId).run();
    if (!result.meta?.changes) return json({ error: 'not_found' }, 404);
    return json({ ok: true, id: videoId, moderation_status: body.status });
  }

  return json({ error: 'method_not_allowed' }, 405);
}
