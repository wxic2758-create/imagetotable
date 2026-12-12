const names = new Set([
  'page_view',
  'task_start',
  'task_complete',
  'task_error',
  'tool_job',
  'export',
  'share',
  'checkout',
  'purchase',
]);
const fields = new Set([
  'entrance',
  'utm_source',
  'referrer',
  'reason',
  'attempt_id',
  'retry',
  'format',
  'tool',
  'status',
  'duration_ms',
  'mode',
]);
export async function events(request, env) {
  const reply = (status, error) =>
    Response.json(error ? { error } : { ok: true }, { status, headers: { 'Cache-Control': 'no-store' } });
  if (request.method !== 'POST') return reply(405, 'method_not_allowed');
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return reply(403, 'invalid_origin');
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    return reply(415, 'unsupported_media_type');
  if (Number(request.headers.get('content-length')) > 4096) return reply(413, 'body_too_large');
  const text = await request.text();
  if (text.length > 4096) return reply(413, 'body_too_large');
  let b;
  try {
    b = JSON.parse(text);
  } catch {
    return reply(400, 'invalid_event');
  }
  if (
    !b ||
    !names.has(b.name) ||
    typeof b.path !== 'string' ||
    !/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(b.path) ||
    b.path.length > 200
  )
    return reply(400, 'invalid_event');
  const props = {};
  if (b.props != null && (typeof b.props !== 'object' || Array.isArray(b.props)))
    return reply(400, 'invalid_props');
  for (const [key, value] of Object.entries(b.props || {}))
    if (
      fields.has(key) &&
      (typeof value === 'boolean' ||
        Number.isFinite(value) ||
        (typeof value === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(value)))
    )
      props[key] = value;
  const now = Date.now(),
    minute = Math.floor(now / 60000);
  const visitor =
    (env.SHIPSITE_ENVIRONMENT === 'preview' && request.headers.get('x-shipsite-qa-visit')) ||
    request.headers.get('cf-connecting-ip') ||
    'unknown';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${minute}:${visitor}`));
  const bucket = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
  const hit = await env.DB.prepare(
    'INSERT INTO event_limits(bucket,expires,hits) VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 WHERE hits<60',
  )
    .bind(bucket, (minute + 1) * 60000)
    .run();
  if (!hit.meta.changes) return reply(429, 'rate_limited');
  const id = 'evt_' + crypto.randomUUID().replaceAll('-', '').slice(-16);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM event_limits WHERE expires<=?').bind(now),
    env.DB.prepare('DELETE FROM shipsite_events WHERE occurred_at<?').bind(
      new Date(now - 90 * 86400000).toISOString(),
    ),
    env.DB.prepare('INSERT INTO shipsite_events(id,name,path,props,occurred_at) VALUES(?,?,?,?,?)').bind(
      id,
      b.name,
      b.path,
      JSON.stringify(props),
      new Date(now).toISOString(),
    ),
  ]);
  return reply(201);
}
